FROM alpine:3.25.0@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc

RUN apk add --no-cache unbound \
    && mkdir -p /var/lib/unbound \
    && chown -R unbound:unbound /var/lib/unbound

COPY unbound.conf /etc/unbound/unbound.conf
COPY root.hints /etc/unbound/root.hints
COPY entrypoint.sh /usr/local/bin/izakhono-unbound-entrypoint

RUN chmod 0755 /usr/local/bin/izakhono-unbound-entrypoint

USER unbound
EXPOSE 5335/udp 5335/tcp
ENTRYPOINT ["/usr/local/bin/izakhono-unbound-entrypoint"]
