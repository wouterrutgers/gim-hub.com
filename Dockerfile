FROM dunglas/frankenphp:php8.6 AS base

RUN apt-get update \
    && apt-get install -y --no-install-recommends supervisor \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://raw.githubusercontent.com/pear/pearweb_phars/72aa5f771f56aaf826641b21159453f993e44450/install-pear-nozlib.phar -o /tmp/install-pear.phar \
    && echo "a71349da29f1a6e3f0792695b167e582375a93c70c0e9d35e7c4675697c5f039  /tmp/install-pear.phar" | sha256sum -c - \
    && php -n /tmp/install-pear.phar -d /usr/local/lib/php -b /usr/local/bin \
    && rm /tmp/install-pear.phar

RUN install-php-extensions \
    mbstring \
    pcntl \
    pdo_mysql \
    pdo_sqlite \
    redis-6.4.0RC2 \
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

FROM base AS production

ARG GIM_HUB_RELEASE
ENV GIM_HUB_RELEASE=${GIM_HUB_RELEASE}

COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
COPY docker/octane.sh /usr/local/bin/octane.sh
COPY docker/supervisord.conf /etc/supervisor/supervisord.conf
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

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD curl -f http://localhost:8000/up || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
