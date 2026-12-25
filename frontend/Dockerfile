# Multi-stage build: Node builds static assets, Nginx serves them and proxies /api.
FROM node:26.14.0-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN npm run build

# Stable branch (even minor); the 1.30 tag is rebuilt with each patch release.
FROM nginx:1.31-alpine AS runtime

# - apk upgrade: Alpine fixes published after the base image was built (the Trivy gate in
#   ecr-gitops.yml blocks fixable CRITICALs).
# - Run as the image's nginx user (uid 101) instead of root: no `user` directive, the pid file
#   in /tmp, and the cache directory owned by nginx. The server listens on 8080 (nginx.conf).
RUN apk upgrade --no-cache && \
    sed -i -e '/^user /d' -e 's#^pid .*#pid /tmp/nginx.pid;#' /etc/nginx/nginx.conf && \
    chown -R 101:101 /var/cache/nginx

COPY nginx.conf /etc/nginx/conf.d/default.conf
# Outside conf.d: the image's main config includes conf.d/*.conf at http level.
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY api-proxy.conf /etc/nginx/snippets/api-proxy.conf
COPY --from=build /app/dist /usr/share/nginx/html

# Numeric so Kubernetes can enforce runAsNonRoot.
USER 101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
