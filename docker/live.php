<?php

require 'vendor/autoload.php';

$path = getenv('APP_CONFIG_CACHE') ?: 'bootstrap/cache/config.php';
$config = require $path;
$url = preg_replace('#^tls://#', 'rediss://', $config['database']['redis']['live']['url']);

if (filled($url) && filled($config['services']['live']['url'])) {
    pcntl_exec('/usr/local/bin/live-relay', [], ['LIVE_REDIS_URL' => $url]);
    exit(1);
}
