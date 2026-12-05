# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

GIM Hub serves all members of an Old School RuneScape (OSRS) Group Ironman team. Players use it while playing and away from the game to see what their teammates have, what they are doing, and what the group still needs.

## Product Purpose

Help groups follow each other's progress and collaborate efficiently. Success means that players can find supplies and equipment, coordinate shared goals, and keep up with their teammates' achievements without repeatedly asking for updates.

## Positioning

GIM Hub combines player data synced through RuneLite into a shared group dashboard. It connects the group's items, locations, activity, achievements, and training plans, rather than focusing on a single player's hiscores or inventory.

## Operating Context

- Players install the free GIM Hub plugin from the RuneLite Plugin Hub and connect it with their group name and token. Teammates use the same credentials.
- Game activity and supported player data sync as teammates play. Some containers and storage locations only sync when a player opens or checks them in game.
- Players can use the website on desktop and mobile. The companion sidebar in RuneLite also lets them check group members, activity, and items during play.
- The public demo allows visitors to explore the dashboard with sample data without creating a group.
- The project supports self-hosting.

## Capabilities and Constraints

- Group bank: find owned items across teammates and shared storage, see quantities and locations, filter or pin items, compare values, and export filtered items to Gearscape.
- Wanted: set shared item goals, organize them into nested groups, track outstanding quantities, and plan ingredients and recipes.
- Banked XP: estimate training experience and achievable levels from available supplies, with training methods and setup options.
- Storage log: follow changes to group storage over the past 30 days.
- Activity and history: follow and compare XP, levels, boss kills, raids, drops, quests, and other milestones across group members and time periods.
- Player panels and map: see player status, skills, equipment, locations, and current interactions.
- Achievements: track quests, achievement diaries, collection logs, and combat achievements.
- Free to use. Group access uses shared credentials instead of personal accounts. Selecting a player within a group identifies whose preferences to use, not a separately authenticated identity.
- Preserve synchronized player preferences, saved group switching, pinned items, and existing theme choices (Light, Dark, Browntown, Classic light, and Classic dark).
- Data availability depends on what RuneLite can observe and sync. Not all storage or collection log information is available automatically. Do not imply that an unknown value is zero or that outdated data reflects the player's current state.

## Brand Commitments

Use the existing GIM Hub name, logo assets, and recognizable OSRS terminology. Interface and product copy are in English, with direct language familiar to players and sentence case for UI labels.

## Evidence on Hand

- `README.md` describes the product, onboarding, and supported workflows.
- `screenshots/` contains the demo overview, activity, map, history, and combat achievement captures. These show sample data, not actual player results.
- `resources/api/demo-data.json` and `resources/api/demo/` provide the demo data and simulation.
- `resources/assets/images/`, `resources/assets/icons/`, and `resources/assets/ui/` contain the existing logo, plugin setup imagery, and game-related assets.
- `resources/changelog/` documents shipped features and their limitations.
- `self-host.md` documents the self-hosting workflow.

## Product Principles

1. Put the group first. Make individual progress useful in the context of the team's plans and achievements.
2. Make information actionable. Help players find what they need, where it is, and what remains to be done.
3. Fit naturally into playing OSRS. Make common lookups and progress checks quick, even when the player is occupied with the game.
4. Be honest about synced data. Distinguish known information from missing or stale information.
5. Keep the companion approachable. Preserve simple group access, the demo, and useful workflows on both desktop and mobile.
