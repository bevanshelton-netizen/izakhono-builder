FROM alpine:3.21

RUN apk add --no-cache unbound \
    && mkdir -p /var/lib/unbound \
    && chown -R unbound:unbound /var/lib/unbound

COPY unbound.conf /etc/unbound/unbound.conf
COPY root.hints /etc/unbound/root.hints

USER unbound
EXPOSE 5335/udp 5335/tcp
CMD ["unbound", "-d", "-c", "/etc/unbound/unbound.conf"]
