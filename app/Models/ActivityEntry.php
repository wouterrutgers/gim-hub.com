<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ActivityEntry extends Model
{
    public const int DETAIL_RETENTION_DAYS = 30;

    protected $guarded = [];

    protected $dateFormat = 'Y-m-d H:i:s.v';

    protected $casts = [
        'data' => 'array',
        'revision' => 'integer',
        'started_at' => 'integer',
        'occurred_at' => 'integer',
        'is_weekly' => 'boolean',
    ];

    public function member(): BelongsTo
    {
        return $this->belongsTo(Member::class);
    }

    public function toFeedEntry(): array
    {
        return $this->only(['id', 'member_id', 'revision', 'type', 'started_at', 'occurred_at', 'is_weekly', 'data']);
    }
}
