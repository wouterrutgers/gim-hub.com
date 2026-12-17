<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('member_activity_visits', function (Blueprint $table): void {
            $table->foreignId('member_id')->primary()->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('visited_at');
            $table->json('skills');
            $table->json('boss_counts');
            $table->unsignedBigInteger('ended_at')->nullable();
            $table->boolean('dismissed')->default(false);
            $table->json('recap')->nullable();
            $table->timestamps();
        });
    }
};
