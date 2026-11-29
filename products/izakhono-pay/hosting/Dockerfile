FROM nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10
COPY hosting/nginx.conf /etc/nginx/conf.d/default.conf
COPY hosting/security-headers.conf /etc/nginx/snippets/izakhono-security-headers.conf

# Public customer-facing site, merchant entry page and public legal/product pages.
COPY index.html /usr/share/nginx/html/index.html
COPY merchant.html /usr/share/nginx/html/merchant.html
COPY benefits.html /usr/share/nginx/html/benefits.html
COPY holiday.html /usr/share/nginx/html/holiday.html
COPY rewards.html /usr/share/nginx/html/rewards.html
COPY privacy.html /usr/share/nginx/html/privacy.html
COPY terms.html /usr/share/nginx/html/terms.html
COPY styles.css /usr/share/nginx/html/styles.css
COPY robots.txt /usr/share/nginx/html/robots.txt

# Operational evidence is intentionally excluded from the public web image.
RUN test -s /usr/share/nginx/html/index.html \
 && test -s /usr/share/nginx/html/merchant.html \
 && test -s /usr/share/nginx/html/benefits.html \
 && test -s /usr/share/nginx/html/holiday.html \
 && test -s /usr/share/nginx/html/rewards.html \
 && test -s /usr/share/nginx/html/privacy.html \
 && test -s /usr/share/nginx/html/terms.html \
 && test -s /usr/share/nginx/html/styles.css \
 && test -s /usr/share/nginx/html/robots.txt \
 && test ! -e /usr/share/nginx/html/ops-evidence.html \
 && nginx -t

EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/health || exit 1

# Run Nginx entirely as its unprivileged image user. The writable runtime
# paths are tmpfs mounts owned by UID/GID 101; no startup chown is required.
USER 101:101
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
