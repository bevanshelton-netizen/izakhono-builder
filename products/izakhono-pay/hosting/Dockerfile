FROM nginx:1.27-alpine
COPY hosting/nginx.conf /etc/nginx/conf.d/default.conf
COPY hosting/security-headers.conf /etc/nginx/snippets/izakhono-security-headers.conf
COPY index.html /usr/share/nginx/html/index.html
COPY merchant.html /usr/share/nginx/html/merchant.html
RUN test -s /usr/share/nginx/html/index.html \
 && test -s /usr/share/nginx/html/merchant.html \
 && nginx -t
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/health || exit 1

# Bypass the upstream entrypoint's startup chown/tuning scripts. The runtime
# mounts writable Nginx temp paths with the nginx worker's UID/GID instead.
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
