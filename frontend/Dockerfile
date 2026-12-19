# Multi-stage build: Node builds static assets, Nginx serves them and proxies /api.
FROM node:22.22.2-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN npm run build

FROM nginx:1.27-alpine AS runtime

# The base tag is no longer rebuilt: pull Alpine security fixes (OpenSSL, brotli, ...) so the
# image passes the Trivy gate in ecr-gitops.yml (fixable CRITICALs block the deploy).
RUN apk upgrade --no-cache

COPY nginx.conf /etc/nginx/conf.d/default.conf
# Outside conf.d: the image's main config includes conf.d/*.conf at http level.
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY api-proxy.conf /etc/nginx/snippets/api-proxy.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
