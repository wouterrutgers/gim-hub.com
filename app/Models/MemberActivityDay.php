<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MemberActivityDay extends Model
{
    public $timestamps = false;

    protected $guarded = [];

    protected $casts = [
        'was_active' => 'boolean',
        'loot_value' => 'integer',
        'best_drop' => 'array',
    ];
}
