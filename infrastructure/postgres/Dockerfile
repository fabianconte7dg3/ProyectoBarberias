FROM postgres:16-alpine

RUN apk add --no-cache pgbackrest tzdata

COPY pgbackrest-configure.sh /usr/local/bin/pgbackrest-configure.sh
COPY pgbackrest-archive-push.sh /usr/local/bin/pgbackrest-archive-push.sh
COPY pgbackrest-scheduler.sh /usr/local/bin/pgbackrest-scheduler.sh
COPY entrypoint-pgbackrest.sh /usr/local/bin/entrypoint-pgbackrest.sh

RUN chmod +x /usr/local/bin/pgbackrest-configure.sh \
             /usr/local/bin/pgbackrest-archive-push.sh \
             /usr/local/bin/pgbackrest-scheduler.sh \
             /usr/local/bin/entrypoint-pgbackrest.sh \
    && mkdir -p /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest \
    && chown -R postgres:postgres /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest

ENTRYPOINT ["/usr/local/bin/entrypoint-pgbackrest.sh"]
CMD ["postgres"]
