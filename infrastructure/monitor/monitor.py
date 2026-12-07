#!/usr/bin/env python3
"""
Monitor autoalojado de disponibilidad y antigüedad de backups para Volumetrix.
Vigila API (/health), Web, PostgreSQL, Redis y último backup pgBackRest.
Sin dependencias externas ni paneles expuestos; envía alertas por Webhook y/o SMTP
solo cuando están configurados por variables de entorno.
"""
from __future__ import annotations

import json
import os
import signal
import smtplib
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Callable

HEARTBEAT_FILE = "/tmp/monitor.heartbeat"
RUNNING = True


def handle_signal(signum: int, _frame: object) -> None:
    global RUNNING
    log(f"Señal {signum} recibida, deteniendo monitor...")
    RUNNING = False


def log(msg: str) -> None:
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    print(f"[{ts}] {msg}", flush=True)


def env_int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    return int(raw) if raw else default


def env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name, "").strip().lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "y", "on")


@dataclass
class CheckResult:
    ok: bool
    detail: str


@dataclass
class CheckState:
    status: str = "UNKNOWN"  # UNKNOWN | UP | DOWN
    consecutive_failures: int = 0
    last_alert_ts: float = 0.0
    last_detail: str = ""


def check_http(url: str, timeout: int, host_header: str = "", expect_json_ok: bool = False) -> CheckResult:
    req = urllib.request.Request(url, method="GET")
    if host_header:
        req.add_header("Host", host_header)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            code = resp.getcode()
            body = resp.read(4096).decode("utf-8", errors="replace")
            if code < 200 or code >= 400:
                return CheckResult(False, f"HTTP {code}")
            if expect_json_ok:
                try:
                    data = json.loads(body)
                    if data.get("status") != "ok":
                        return CheckResult(False, f"JSON inesperado: {body[:120]}")
                except json.JSONDecodeError:
                    return CheckResult(False, f"Respuesta no JSON: {body[:120]}")
            return CheckResult(True, f"HTTP {code}")
    except urllib.error.HTTPError as exc:
        return CheckResult(False, f"HTTP {exc.code}: {exc.reason}")
    except Exception as exc:
        return CheckResult(False, str(exc))


def check_postgres(host: str, port: int, user: str, timeout: int) -> CheckResult:
    try:
        res = subprocess.run(
            ["pg_isready", "-h", host, "-p", str(port), "-U", user, "-t", str(timeout)],
            capture_output=True,
            text=True,
            timeout=timeout + 2,
        )
        output = (res.stdout or res.stderr).strip()
        if res.returncode == 0:
            return CheckResult(True, output or "accepting connections")
        return CheckResult(False, output or f"pg_isready exit {res.returncode}")
    except Exception as exc:
        return CheckResult(False, str(exc))


def check_redis(host: str, port: int, timeout: int) -> CheckResult:
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            sock.settimeout(timeout)
            sock.sendall(b"*1\r\n$4\r\nPING\r\n")
            reply = sock.recv(64)
            if reply.startswith(b"+PONG"):
                return CheckResult(True, "PONG")
            return CheckResult(False, f"Respuesta Redis inesperada: {reply!r}")
    except Exception as exc:
        return CheckResult(False, str(exc))


def check_archiver_status(
    pg_host: str,
    pg_port: int,
    pg_user: str,
    pg_password: str,
    pg_db: str,
    timeout: int,
    state: dict[str, int] | None = None,
) -> tuple[CheckResult, dict[str, int | str]]:
    if not pg_host:
        return CheckResult(True, "sin pg_host"), {}

    env = os.environ.copy()
    if pg_password:
        env["PGPASSWORD"] = pg_password
    env["PGCONNECT_TIMEOUT"] = str(max(timeout, 3))

    query = (
        "SELECT current_setting('archive_mode'), "
        "archived_count, failed_count, "
        "COALESCE(EXTRACT(EPOCH FROM last_archived_time)::bigint, 0), "
        "COALESCE(EXTRACT(EPOCH FROM last_failed_time)::bigint, 0), "
        "COALESCE(last_failed_wal, ''), "
        "COALESCE(last_archived_wal, '') "
        "FROM pg_stat_archiver;"
    )
    try:
        res = subprocess.run(
            [
                "psql",
                "-h",
                pg_host,
                "-p",
                str(pg_port),
                "-U",
                pg_user,
                "-d",
                pg_db,
                "-t",
                "-A",
                "-F",
                "|",
                "-c",
                query,
            ],
            env=env,
            capture_output=True,
            text=True,
            timeout=max(timeout + 2, 5),
        )
        if res.returncode != 0:
            err = (res.stderr or res.stdout).strip()
            return CheckResult(False, f"No se pudo consultar pg_stat_archiver: {err[:200]}"), {}

        line = (res.stdout or "").strip().splitlines()
        if not line:
            return CheckResult(False, "pg_stat_archiver no devolvió filas"), {}

        parts = line[0].split("|")
        if len(parts) < 7:
            return CheckResult(False, f"Salida inesperada de pg_stat_archiver: {line[0][:120]}"), {}

        archive_mode = parts[0].strip()
        archived_count = int(parts[1])
        failed_count = int(parts[2])
        last_archived_epoch = int(parts[3])
        last_failed_epoch = int(parts[4])
        last_failed_wal = parts[5].strip()
        last_archived_wal = parts[6].strip()

        prev_failed = state.get("failed_count") if state is not None else None
        if state is not None:
            state["failed_count"] = failed_count

        if archive_mode not in ("on", "always"):
            return (
                CheckResult(False, f"archive_mode='{archive_mode}' con BACKUP_ENABLED=true"),
                {},
            )

        if failed_count > 0 and (
            last_archived_epoch == 0 or last_failed_epoch >= last_archived_epoch
        ):
            return (
                CheckResult(
                    False,
                    f"Fallo de archivado WAL en pg_stat_archiver (failed_count={failed_count}, last_failed_wal={last_failed_wal or '?'})",
                ),
                {},
            )

        if prev_failed is not None and failed_count > prev_failed:
            return (
                CheckResult(
                    False,
                    f"Nuevos fallos de archivado WAL en pg_stat_archiver ({prev_failed}->{failed_count}, last_failed_wal={last_failed_wal or '?'})",
                ),
                {},
            )

        meta: dict[str, int | str] = {
            "archived_count": archived_count,
            "failed_count": failed_count,
            "last_archived_epoch": last_archived_epoch,
            "last_failed_epoch": last_failed_epoch,
            "last_failed_wal": last_failed_wal,
            "last_archived_wal": last_archived_wal,
        }
        return CheckResult(True, "archiver ok"), meta
    except Exception as exc:
        return CheckResult(False, f"Error consultando pg_stat_archiver: {exc}"), {}


def check_backup_age(
    stanza: str,
    max_age_seconds: int,
    timeout: int,
    pg_host: str = "",
    pg_port: int = 5432,
    pg_user: str = "postgres",
    pg_password: str = "",
    pg_db: str = "volumetrix",
    state: dict[str, int] | None = None,
) -> CheckResult:
    archiver_res, archiver_meta = check_archiver_status(
        pg_host=pg_host,
        pg_port=pg_port,
        pg_user=pg_user,
        pg_password=pg_password,
        pg_db=pg_db,
        timeout=timeout,
        state=state,
    )
    if not archiver_res.ok:
        return archiver_res

    config_file = os.environ.get("PGBACKREST_CONFIG", "/etc/pgbackrest/pgbackrest.conf")
    try:
        res = subprocess.run(
            [
                "gosu",
                "postgres",
                "pgbackrest",
                f"--config={config_file}",
                f"--stanza={stanza}",
                "info",
                "--output=json",
            ],
            capture_output=True,
            text=True,
            timeout=max(timeout * 3, 15),
        )
        if res.returncode != 0:
            err = (res.stderr or res.stdout).strip()
            return CheckResult(False, f"pgbackrest info falló: {err[:200]}")

        stanzas = json.loads(res.stdout)
        if not stanzas:
            return CheckResult(False, f"Stanza '{stanza}' no encontrada")

        stanza_info = stanzas[0]
        stanza_status = stanza_info.get("status", {})
        status_code = stanza_status.get("code")
        if status_code != 0:
            status_msg = stanza_status.get("message", "error desconocido")
            return CheckResult(
                False,
                f"Stanza '{stanza}' en estado error (code={status_code}): {status_msg}",
            )

        backups = stanza_info.get("backup", [])
        if not backups:
            return CheckResult(False, f"Sin backups registrados en stanza '{stanza}'")

        latest = max(backups, key=lambda b: b.get("timestamp", {}).get("stop", 0))
        stop_ts = int(latest.get("timestamp", {}).get("stop", 0))
        if stop_ts <= 0:
            return CheckResult(False, "Backup sin timestamp.stop válido")

        # Detecta posible pérdida de continuidad PITR si archive-push-queue-max
        # descartó WALs tras un fallo (Postgres ve archived_count avanzar, pero el WAL
        # nunca llegó al repositorio).
        if archiver_meta:
            failed_count = int(archiver_meta.get("failed_count", 0))
            last_failed_epoch = int(archiver_meta.get("last_failed_epoch", 0))
            last_archived_epoch = int(archiver_meta.get("last_archived_epoch", 0))
            last_archived_wal = str(archiver_meta.get("last_archived_wal", ""))
            archives = stanza_info.get("archive", [])
            archive_max = str(archives[-1].get("max") or "") if archives else ""
            now_ts = int(time.time())
            if (
                failed_count > 0
                and last_failed_epoch > stop_ts
                and last_archived_epoch > 0
                and (now_ts - last_archived_epoch) > 15
                and last_archived_wal
                and (not archive_max or last_archived_wal[:24] > archive_max[:24])
            ):
                return CheckResult(
                    False,
                    f"Posible WAL descartado tras fallo (last_archived_wal={last_archived_wal[:24]}, repo_max={archive_max[:24] or 'none'}); requiere nuevo backup",
                )

        age_seconds = int(time.time()) - stop_ts
        label = latest.get("label", "?")
        btype = latest.get("type", "?")
        if age_seconds > max_age_seconds:
            return CheckResult(
                False,
                f"Último backup ({label}/{btype}) tiene {age_seconds}s > límite {max_age_seconds}s",
            )
        return CheckResult(True, f"{label} ({btype}), antigüedad {age_seconds}s <= {max_age_seconds}s")
    except Exception as exc:
        return CheckResult(False, str(exc))


def send_webhook(url: str, auth_header: str, payload: dict) -> None:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "volumetrix-monitor/1.0")
    if auth_header:
        req.add_header("Authorization", auth_header)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            log(f"Webhook enviado ({payload['event']} -> {payload['service']}): HTTP {resp.getcode()}")
    except Exception as exc:
        log(f"ERROR enviando webhook: {exc}")


def send_smtp(
    host: str,
    port: int,
    user: str,
    password: str,
    mail_from: str,
    recipients: list[str],
    tls_mode: str,
    subject: str,
    body: str,
) -> None:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = mail_from
    msg["To"] = ", ".join(recipients)
    msg.set_content(body)

    try:
        if tls_mode == "ssl":
            ctx = ssl.create_default_context()
            with smtplib.SMTP_SSL(host, port, timeout=15, context=ctx) as server:
                if user and password:
                    server.login(user, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=15) as server:
                if tls_mode == "starttls":
                    ctx = ssl.create_default_context()
                    server.starttls(context=ctx)
                if user and password:
                    server.login(user, password)
                server.send_message(msg)
        log(f"Correo SMTP enviado a {', '.join(recipients)}: {subject}")
    except Exception as exc:
        log(f"ERROR enviando correo SMTP: {exc}")


def notify(service: str, status: str, detail: str, environment: str) -> None:
    event = "service_down" if status == "down" else "service_recovered"
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    prefix = "ALERTA" if status == "down" else "RECUPERADO"
    message = f"[{prefix}] [{environment}] {service}: {detail}"

    webhook_url = os.environ.get("MONITOR_WEBHOOK_URL", "").strip()
    webhook_auth = os.environ.get("MONITOR_WEBHOOK_AUTH_HEADER", "").strip()
    if webhook_url:
        payload = {
            "event": event,
            "status": status,
            "service": service,
            "environment": environment,
            "message": message,
            "text": message,
            "details": detail,
            "timestamp": ts,
        }
        send_webhook(webhook_url, webhook_auth, payload)

    smtp_host = os.environ.get("MONITOR_SMTP_HOST", "").strip()
    smtp_to_raw = os.environ.get("MONITOR_SMTP_TO", "").strip()
    if smtp_host and smtp_to_raw:
        recipients = [addr.strip() for addr in smtp_to_raw.split(",") if addr.strip()]
        if recipients:
            smtp_port = env_int("MONITOR_SMTP_PORT", 587)
            smtp_user = os.environ.get("MONITOR_SMTP_USER", "").strip()
            smtp_pass = os.environ.get("MONITOR_SMTP_PASS", "").strip()
            smtp_from = os.environ.get("MONITOR_SMTP_FROM", "").strip() or smtp_user or "monitor@volumetrix.local"
            smtp_tls = os.environ.get("MONITOR_SMTP_TLS", "starttls").strip().lower()
            send_smtp(
                host=smtp_host,
                port=smtp_port,
                user=smtp_user,
                password=smtp_pass,
                mail_from=smtp_from,
                recipients=recipients,
                tls_mode=smtp_tls,
                subject=message,
                body=f"{message}\nTimestamp: {ts}\nDetalle: {detail}\n",
            )


def build_checks(timeout: int) -> dict[str, Callable[[], CheckResult]]:
    checks: dict[str, Callable[[], CheckResult]] = {}

    api_url = os.environ.get("MONITOR_API_URL", "http://api:4000/health").strip()
    if api_url:
        checks["api"] = lambda u=api_url: check_http(u, timeout=timeout, expect_json_ok=True)

    web_url = os.environ.get("MONITOR_WEB_URL", "http://web:3000/").strip()
    web_host = os.environ.get("MONITOR_WEB_HOST_HEADER", "localhost").strip()
    if web_url:
        checks["web"] = lambda u=web_url, h=web_host: check_http(u, timeout=timeout, host_header=h)

    pg_host = os.environ.get("MONITOR_PG_HOST", "postgres").strip()
    pg_port = env_int("MONITOR_PG_PORT", 5432)
    pg_user = os.environ.get("MONITOR_PG_USER", os.environ.get("POSTGRES_USER", "postgres")).strip()
    pg_password = os.environ.get("MONITOR_PG_PASSWORD", os.environ.get("POSTGRES_PASSWORD", ""))
    pg_db = os.environ.get("MONITOR_PG_DB", os.environ.get("POSTGRES_DB", "volumetrix")).strip()
    if pg_host:
        checks["postgres"] = lambda h=pg_host, p=pg_port, u=pg_user: check_postgres(h, p, u, timeout=timeout)

    redis_host = os.environ.get("MONITOR_REDIS_HOST", "redis").strip()
    redis_port = env_int("MONITOR_REDIS_PORT", 6379)
    if redis_host:
        checks["redis"] = lambda h=redis_host, p=redis_port: check_redis(h, p, timeout=timeout)

    if env_bool("MONITOR_BACKUP_CHECK", True) and env_bool("BACKUP_ENABLED", False):
        stanza = os.environ.get("BACKUP_STANZA", "volumetrix").strip()
        max_age_sec = env_int(
            "MONITOR_BACKUP_MAX_AGE_SECONDS",
            env_int("MONITOR_BACKUP_MAX_AGE_HOURS", 26) * 3600,
        )
        archiver_state: dict[str, int] = {}
        checks["backup"] = (
            lambda s=stanza, m=max_age_sec, h=pg_host, p=pg_port, u=pg_user, pw=pg_password, db=pg_db, st=archiver_state: check_backup_age(
                s,
                m,
                timeout=timeout,
                pg_host=h,
                pg_port=p,
                pg_user=u,
                pg_password=pw,
                pg_db=db,
                state=st,
            )
        )

    return checks


def write_heartbeat() -> None:
    try:
        with open(HEARTBEAT_FILE, "w", encoding="utf-8") as fh:
            fh.write(str(int(time.time())))
    except OSError as exc:
        log(f"No se pudo escribir heartbeat: {exc}")


def main() -> int:
    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    environment = os.environ.get("MONITOR_ENVIRONMENT", "production").strip()
    interval = env_int("MONITOR_INTERVAL_SECONDS", 30)
    timeout = env_int("MONITOR_TIMEOUT_SECONDS", 5)
    threshold = max(1, env_int("MONITOR_FAILURE_THRESHOLD", 2))
    renotify = env_int("MONITOR_RENOTIFY_SECONDS", 3600)

    webhook_configured = bool(os.environ.get("MONITOR_WEBHOOK_URL", "").strip())
    smtp_configured = bool(
        os.environ.get("MONITOR_SMTP_HOST", "").strip() and os.environ.get("MONITOR_SMTP_TO", "").strip()
    )

    checks = build_checks(timeout=timeout)
    states = {name: CheckState() for name in checks}

    log(
        f"Monitor iniciado (entorno={environment}, intervalo={interval}s, "
        f"umbral_fallos={threshold}, checks={list(checks.keys())})"
    )
    if not webhook_configured and not smtp_configured:
        log("Alertas desactivadas: ni MONITOR_WEBHOOK_URL ni SMTP configurados (solo logging local).")
    else:
        channels = []
        if webhook_configured:
            channels.append("webhook")
        if smtp_configured:
            channels.append("smtp")
        log(f"Canales de alerta activos: {', '.join(channels)}")

    while RUNNING:
        now = time.time()
        for name, fn in checks.items():
            state = states[name]
            result = fn()
            state.last_detail = result.detail

            if result.ok:
                prev_status = state.status
                state.consecutive_failures = 0
                state.status = "UP"
                if prev_status == "DOWN":
                    log(f"RECUPERADO {name}: {result.detail}")
                    notify(name, "recovered", result.detail, environment)
                    state.last_alert_ts = 0.0
                elif prev_status == "UNKNOWN":
                    log(f"OK inicial {name}: {result.detail}")
            else:
                state.consecutive_failures += 1
                log(
                    f"FALLO {name} ({state.consecutive_failures}/{threshold}): {result.detail}"
                )
                if state.consecutive_failures >= threshold:
                    should_alert = state.status != "DOWN" or (
                        renotify > 0 and (now - state.last_alert_ts) >= renotify
                    )
                    state.status = "DOWN"
                    if should_alert:
                        state.last_alert_ts = now
                        notify(name, "down", result.detail, environment)

        write_heartbeat()

        slept = 0
        while RUNNING and slept < interval:
            time.sleep(1)
            slept += 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
