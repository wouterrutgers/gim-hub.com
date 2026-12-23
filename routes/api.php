<?php

use App\Http\Controllers\GroupActivityController;
use App\Http\Controllers\GroupController;
use App\Http\Controllers\GroupMemberController;
use App\Http\Controllers\GroupStorageLogController;
use App\Http\Controllers\GroupWantedItemController;
use App\Http\Controllers\LiveController;
use App\Http\Controllers\MemberActivityVisitController;
use App\Http\Controllers\MemberPreferencesController;
use App\Http\Controllers\UnauthedController;
use App\Http\Middleware\AuthenticateGroup;
use Illuminate\Support\Facades\Route;

Route::get('/ge-prices.json', [UnauthedController::class, 'getGEPrices']);
Route::get('/game-data', [UnauthedController::class, 'getGameData']);
Route::get('/changelog', [UnauthedController::class, 'getChangelog']);

Route::post('/create-group', [GroupController::class, 'createGroup']);

Route::middleware(AuthenticateGroup::class)->prefix('group/{group}')->group(function () {
    Route::post('/live/check', [LiveController::class, 'check']);
    Route::post('/live/{member}/watch', [LiveController::class, 'watch'])->whereNumber('member');
    Route::post('/members/{member}/activity-visit', [MemberActivityVisitController::class, 'store'])->whereNumber('member');
    Route::patch('/members/{member}/activity-visit', [MemberActivityVisitController::class, 'update'])->whereNumber('member');
    Route::get('/members/{member}/preferences', [MemberPreferencesController::class, 'show'])->whereNumber('member');
    Route::patch('/members/{member}/preferences', [MemberPreferencesController::class, 'update'])->whereNumber('member');
    Route::post('/add-group-member', [GroupMemberController::class, 'addGroupMember']);
    Route::delete('/delete-group-member', [GroupMemberController::class, 'deleteGroupMember']);
    Route::put('/rename-group-member', [GroupMemberController::class, 'renameGroupMember']);
    Route::put('/reorder-group-members', [GroupMemberController::class, 'reorderGroupMembers']);
    Route::post('/update-group-member', [GroupMemberController::class, 'updateGroupMember']);
    Route::get('/activity', [GroupActivityController::class, 'index']);
    Route::get('/activity/player/{member}', [GroupActivityController::class, 'player'])->whereNumber('member');
    Route::put('/update-member-color', [GroupMemberController::class, 'updateMemberColor']);
    Route::get('/get-group-data', [GroupMemberController::class, 'getGroupData']);
    Route::get('/storage-log', [GroupStorageLogController::class, 'index']);
    Route::get('/wanted-items', [GroupWantedItemController::class, 'index']);
    Route::put('/wanted-items', [GroupWantedItemController::class, 'update']);
    Route::post('/wanted-items/categories', [GroupWantedItemController::class, 'createCategory']);
    Route::patch('/wanted-items/categories/{category}', [GroupWantedItemController::class, 'updateCategory'])->whereNumber('category');
    Route::delete('/wanted-items/categories/{category}', [GroupWantedItemController::class, 'destroyCategory'])->whereNumber('category');
    Route::patch('/wanted-items/categories/order', [GroupWantedItemController::class, 'reorder']);
    Route::delete('/wanted-items/{item}', [GroupWantedItemController::class, 'destroy'])->whereNumber('item');
    Route::get('/get-skill-data', [GroupMemberController::class, 'getSkillData']);
    Route::get('/collection-log', [GroupMemberController::class, 'getCollectionLog']);
    Route::get('/am-i-logged-in', [GroupMemberController::class, 'amILoggedIn']);
    Route::get('/am-i-in-group', [GroupMemberController::class, 'amIInGroup']);
    Route::get('/hiscores', [GroupMemberController::class, 'getHiscores']);
});
