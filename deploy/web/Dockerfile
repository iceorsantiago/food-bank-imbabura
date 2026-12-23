# Web image: builds the Vite SPA and serves it with nginx, which also proxies /api to the API.
# Build from the repository root: docker build -f deploy/web/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
# Empty API URL: the app calls /api on its own origin and nginx forwards it to the API container.
ENV VITE_API_URL=
RUN npm run build

FROM nginx:stable-alpine
COPY deploy/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
