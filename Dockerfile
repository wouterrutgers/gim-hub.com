FROM dunglas/frankenphp:php8.6 AS base

RUN apt-get update \
    && apt-get install -y --no-install-recommends supervisor \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/mlocati/install-php-extensions:latest /usr/bin/install-php-extensions /usr/local/bin/

RUN install-php-extensions --unsupported-extensions=force \
    mbstring \
    pcntl \
    pdo_mysql \
    pdo_sqlite \
    phpredis/phpredis:6.4.0RC2 \
    bcmath \
    zip \
    opcache

COPY --from=composer:latest /usr/bin/composer /usr/bin/composer

WORKDIR /app

FROM base AS dependencies

COPY composer.json composer.lock ./

RUN --mount=type=cache,target=/root/.composer/cache \
    composer install --no-dev --prefer-dist --no-interaction --classmap-authoritative --no-scripts

FROM node:26-alpine AS assets
WORKDIR /build

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

RUN npm install --global "$(node --print 'require("./package.json").packageManager.split("+")[0]')"

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

COPY vite.config.js ./
COPY resources ./resources
COPY public ./public

RUN pnpm run bundle

FROM golang:1.26-alpine AS live
WORKDIR /build

COPY docker/live/go.mod docker/live/go.sum ./
RUN go mod download

COPY docker/live ./
RUN CGO_ENABLED=0 GOMAXPROCS=2 go build -p 1 -trimpath -o /live-relay .

FROM base AS production

ARG GIM_HUB_RELEASE
ENV GIM_HUB_RELEASE=${GIM_HUB_RELEASE}

COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
COPY docker/octane.sh /usr/local/bin/octane.sh
COPY docker/supervisord.conf /etc/supervisor/supervisord.conf
COPY --from=live /live-relay /usr/local/bin/live-relay
RUN chmod +x /usr/local/bin/entrypoint.sh /usr/local/bin/octane.sh

COPY . /app

COPY --from=dependencies /app/vendor ./vendor

COPY --from=assets /build/public/build /app/public/build
COPY --from=assets /build/public/hashed /app/public/hashed
COPY --from=assets /build/resources/views/index.blade.php /app/resources/views/index.blade.php

RUN composer dump-autoload --optimize --classmap-authoritative --no-dev --no-interaction

RUN chown -R www-data:www-data storage bootstrap/cache \
    && chmod -R 775 storage bootstrap/cache

RUN rm -rf .git*

EXPOSE 8000 8090

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD curl -f http://localhost:8000/up || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
