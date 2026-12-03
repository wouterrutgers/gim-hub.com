<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Member extends Model
{
    protected $guarded = [];

    protected $casts = [
        'preferences' => 'array',
    ];

    public const SHARED_MEMBER = '@SHARED';

    public const DEFAULT_COLOR_HUES = [330, 100, 230, 170, 40];

    public const PROPERTY_KEYS = [
        'stats', 'coordinates', 'skills', 'quests', 'inventory', 'equipment',
        'bank', 'rune_pouch', 'seed_vault', 'potion_storage', 'poh_costume_room',
        'poh_spice_rack', 'poh_pet_house', 'poh_servants_moneybag',
        'blast_furnace_coffer', 'nightmare_zone_coffer', 'scar_essence_mine_coffer',
        'plank_sack', 'master_scroll_book', 'essence_pouches', 'tackle_box',
        'tool_leprechaun', 'elnock_inquisitor',
        'coal_bag', 'fish_barrel', 'herb_sack', 'looting_bag', 'seed_box', 'gem_bag', 'chugging_barrel', 'stash_units',
        'meat_pouch', 'log_basket', 'reagent_pouch', 'fur_pouch', 'bolt_pouch', 'forestry_kit', 'huntsmans_kit',
        'bow_string_spool', 'steel_key_ring', 'flamtaer_bag', 'bottomless_compost_bucket', 'gnomish_firelighter',
        'blast_furnace', 'fossil_storage', 'balloon_transport', 'sandstorm', 'hallowed_sepulchre', 'cargo_holds',
        'quiver', 'diary_vars', 'combat_achievements', 'interacting', 'timezone', 'collection_log_stats',
    ];

    // Keys that represent a partial view of an item collection, like items that the plugin has seen removed from an unopened tackle box.
    public const PARTIAL_PROPERTY_KEYS = [
        'bank' => 'bank_partial',
        'tackle_box' => 'tackle_box_partial',
    ];

    public function getProperty(string $key): ?MemberProperty
    {
        return $this->properties->firstWhere('key', '=', $key);
    }

    public function group(): BelongsTo
    {
        return $this->belongsTo(Group::class);
    }

    public function properties(): HasMany
    {
        return $this->hasMany(MemberProperty::class);
    }

    public function collectionLogs(): HasMany
    {
        return $this->hasMany(CollectionLog::class);
    }

    public function skillStats(): HasMany
    {
        return $this->hasMany(SkillStat::class);
    }
}
