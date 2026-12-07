FROM postgres:16-alpine

RUN apk add --no-cache python3 pgbackrest tzdata

COPY postgres/pgbackrest-configure.sh /usr/local/bin/pgbackrest-configure.sh
COPY monitor/monitor.py /usr/local/bin/monitor.py
COPY monitor/entrypoint-monitor.sh /usr/local/bin/entrypoint-monitor.sh

RUN chmod +x /usr/local/bin/pgbackrest-configure.sh \
             /usr/local/bin/entrypoint-monitor.sh \
    && mkdir -p /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest \
    && chown -R postgres:postgres /etc/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest

ENTRYPOINT ["/usr/local/bin/entrypoint-monitor.sh"]
