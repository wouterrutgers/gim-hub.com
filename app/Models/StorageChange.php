<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\MassPrunable;
use Illuminate\Database\Eloquent\Model;

class StorageChange extends Model
{
    use MassPrunable;

    public const RETENTION_DAYS = 30;

    protected $guarded = [];

    protected $casts = [
        'changes' => 'array',
    ];

    public function prunable(): Builder
    {
        return static::where('created_at', '<', now()->subDays(static::RETENTION_DAYS));
    }
}
