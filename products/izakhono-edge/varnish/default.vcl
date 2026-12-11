vcl 4.1;

backend default {
  .host = "host-runtime";
  .port = "8080";
  .connect_timeout = 3s;
  .first_byte_timeout = 30s;
  .between_bytes_timeout = 30s;
}

sub vcl_recv {
  if (req.method != "GET" && req.method != "HEAD") {
    return (pass);
  }
  if (req.http.Authorization || req.http.Cookie) {
    return (pass);
  }
  if (req.url ~ "^/(api|admin|auth|account|checkout|cart|login|logout|webhooks?)(/|$)") {
    return (pass);
  }
  if (req.url ~ "(?i)(preview|draft|nocache)=1") {
    return (pass);
  }
  return (hash);
}

sub vcl_backend_response {
  if (beresp.status != 200 || beresp.http.Set-Cookie) {
    set beresp.uncacheable = true;
    set beresp.ttl = 0s;
    return (deliver);
  }
  if (beresp.http.Cache-Control ~ "(?i)(private|no-store|no-cache)") {
    set beresp.uncacheable = true;
    set beresp.ttl = 0s;
    return (deliver);
  }
  if (bereq.url ~ "(?i)\\.(css|js|png|jpg|jpeg|webp|avif|svg|woff2?|ttf|ico)(\\?|$)") {
    set beresp.ttl = 1h;
    set beresp.grace = 5m;
  } else {
    set beresp.ttl = 30s;
    set beresp.grace = 10s;
  }
  return (deliver);
}

sub vcl_deliver {
  if (obj.hits > 0) {
    set resp.http.X-IZAKHONO-Cache = "HIT";
  } else {
    set resp.http.X-IZAKHONO-Cache = "MISS";
  }
  unset resp.http.Server;
  return (deliver);
}
