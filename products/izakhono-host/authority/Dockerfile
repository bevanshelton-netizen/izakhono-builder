FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends knot knot-dnsutils ca-certificates util-linux && rm -rf /var/lib/apt/lists/* \
 && usermod -aG knot node
WORKDIR /app
COPY products/izakhono-edge/dns/authority-server.mjs ./dns/authority-server.mjs
COPY products/izakhono-edge/dns/knot-activation.mjs ./dns/knot-activation.mjs
COPY products/izakhono-edge/dns/zone-contract.mjs ./dns/zone-contract.mjs
COPY products/izakhono-edge/dns/zone-renderer.mjs ./dns/zone-renderer.mjs
COPY products/izakhono-edge/src/config-contract.mjs ./src/config-contract.mjs
COPY products/izakhono-host/authority/knot.conf /etc/knot/knot.conf
COPY products/izakhono-host/authority/knot-entrypoint.sh /usr/local/bin/izakhono-knot-entrypoint
RUN chmod 0755 /usr/local/bin/izakhono-knot-entrypoint
ENV NODE_ENV=production PORT=8288
EXPOSE 53/udp 53/tcp 8288
ENTRYPOINT ["/usr/local/bin/izakhono-knot-entrypoint"]
CMD ["node","dns/authority-server.mjs"]
