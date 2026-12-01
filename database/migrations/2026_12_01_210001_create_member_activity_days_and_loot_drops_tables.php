<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('member_activity_days', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('member_id')->constrained()->cascadeOnDelete();
            $table->date('day');
            $table->boolean('was_active')->default(false);
            $table->unsignedBigInteger('loot_value')->default(0);
            $table->json('best_drop')->nullable();
            $table->unique(['member_id', 'day']);
        });

        Schema::create('member_loot_drops', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('member_id')->constrained()->cascadeOnDelete();
            $table->uuid('source_id');
            $table->unsignedInteger('revision');
            $table->date('day')->index();
            $table->unsignedBigInteger('occurred_at');
            $table->unsignedInteger('item_id');
            $table->unsignedInteger('quantity');
            $table->unsignedBigInteger('value');
            $table->string('source', 200);
            $table->unique(['member_id', 'source_id']);
            $table->index(['member_id', 'day', 'value', 'occurred_at']);
        });
    }
};
