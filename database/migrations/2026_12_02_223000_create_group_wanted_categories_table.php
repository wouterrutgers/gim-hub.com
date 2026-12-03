<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('group_wanted_categories', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('group_id')->constrained()->cascadeOnDelete();
            $table->foreignId('parent_id')->nullable()->constrained('group_wanted_categories')->nullOnDelete();
            $table->string('name', 40);
            $table->unsignedInteger('position');
            $table->timestamps();
        });

        Schema::table('group_wanted_items', function (Blueprint $table): void {
            $table->foreignId('category_id')->nullable()->constrained('group_wanted_categories')->nullOnDelete();
        });

        DB::table('groups')->select('id')->whereExists(function ($query): void {
            $query->selectRaw('1')->from('group_wanted_items')->whereColumn('group_id', 'groups.id')->whereNotNull('category');
        })->chunkById(500, function ($groups): void {
            foreach ($groups as $group) {
                $categories = DB::table('group_wanted_items')
                    ->where('group_id', $group->id)
                    ->whereNotNull('category')
                    ->orderBy('priority')
                    ->orderBy('id')
                    ->get(['id', 'category', 'category_position'])
                    ->groupBy('category')
                    ->sort(function ($left, $right): int {
                        return ($left->first()->category_position ?? PHP_INT_MAX) <=> ($right->first()->category_position ?? PHP_INT_MAX)
                            ?: strcasecmp($left->first()->category, $right->first()->category);
                    });

                foreach ($categories->values() as $index => $items) {
                    $categoryId = DB::table('group_wanted_categories')->insertGetId([
                        'group_id' => $group->id,
                        'name' => $items->first()->category,
                        'position' => $index + 1,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);

                    DB::table('group_wanted_items')->whereIn('id', $items->pluck('id'))->update(['category_id' => $categoryId]);
                }
            }
        });

        Schema::table('group_wanted_items', function (Blueprint $table): void {
            $table->dropColumn(['category', 'category_position']);
        });
    }
};
