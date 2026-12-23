# Handoff — состояние на 12 дек 2026 (ветка `feature/gameplay-basics`)

Прочитай сначала `CLAUDE.md` (правила проекта, структура, команды) и `docs/plan/magic-rework.md` (этапы).
Этот файл — только то, чего там нет: что сделано в прошлом чате, что не закоммичено и что дальше.

## Договорённость о ролях
Claude меняет код, читает репозиторий и ищет информацию. **Пользователь сам коммитит, пушит, делает PR и merge.**
Claude не делает `git commit`, `push`, PR и merge.

## Что сделано (всё НЕ закоммичено — см. `git status`)
Магия по замыслу автора (`docs/magic/vision.md`): М0–М9, старое ядро удалено. Оружие: О1 (выносливость, блок,
парирование) и О2 (виды оружия, приёмы F Z H, мастерство вида). О3 начато.

Энергия = чистая/природная × 14 аспектов (`materials.json → aspects`), `PURE` без типа, склонность аспекта (`affinity`).
Каталог способностей из вымысла — `data/magic/fiction.json`, тест `tests/spell-fiction.test.ts`.

Новые явления (блоки в конце `data/magic/blocks.json`):

| Блок | Что делает | Где код | Тест |
|---|---|---|---|
| SUMMON | существо из свойств вещества (камень — голем, огонь — дух) | `src/spell/summon.ts`, `src/world/allies.ts` | `tests/summon.test.ts` |
| CHARM | враг бьёт своих (`turned`), сильный сопротивляется (`world.json → charm.hpPerPower`) | `world.ts → charmFromSpell`, `enemies.ts → thinkTurned` | `tests/charm.test.ts` |
| STOP ★ | время стоит (`paused`); на себя — радиус 9 м | `world.ts → timeStopFromSpell` | `tests/time-stop.test.ts` |
| POISON | `poisoned`: 2,5 урона/с 8 с | данные (`world.json → applies`) | `tests/abilities.test.ts` |
| DOUBLE | двойник-иллюзия: приманка, hp 1, не бьёт | `summon.ts → illusionFromSpell` | то же |
| DISPEL | с цели снимает магию и срывает каст; на себя — `antimagic` 5 с (`spells: 0`) | `world.ts → dispelFromSpell`, `enemies.dispel`, `status.spells`, `combat.ts` | то же |
| RAISE ★ | павший враг или своё существо встаёт духом на время, потом падает | `world.ts → raiseFromSpell`, `allies.ts → specFromFallen`, `web/scene.js` | то же |
| WEAPON (направление) | зачарование клинка: метки/состояния вещества на ударах, +урон, 30 с | `src/spell/enchant.ts` (`enchantFromSpell`, `enchantMove`), `web/app.js → doStrike` | то же |

★ — «высший» блок (`high: true`): маг ниже `stability.json → penalties.high.minLevel` (3) теряет
`perLevelBelow` (8%) стабильности за каждый недостающий уровень. `cast.ts` (опция `level`), `castAsMage` передаёт
уровень; бумажный лист считает мага уровнем 0 (`tools/magic-paper/calc.ts`, `sheets.ts`). В гримуаре помечены ★.

Песочница: `SceneCast` получил `summon`, `charm`, `timeStop`, `dispel`, `raise`, `enchant`; ветки в `web/scene-cast.js → playCast` и `scene-cast-special.js`;
`STATE_NAMES` для новых состояний.

## Проверки на момент передачи
- `npm test` — 159 пройдено, 0 упало.
- `npm run walk` — 100% досягаемость, ловушек 0, все головоломки решаются.
- `npm run paper`, `npm run build:web` — ок.
- `spell:autocheck` (2,4 млн раскладок): POISON 97%, DOUBLE 93%, DISPEL 92% от лучшего явления; STOP и RAISE ~57% —
  ожидаемо (перебор считает мага новичком, штраф высших блоков).
- Браузер (полигон): пылающий клинок поджигает и даёт «Расплав» по железу; двойник, яд, антимагия, «нет павших» — видны;
  ошибок в консоли нет.
- **Не проверено вживую** (только тестами): воскрешение врага в долине, антимагия против мага рун в бою,
  воскрешение павшего голема, бой призванных/подчинённых с волками.

## Что дальше (на выбор пользователя)
1. **Бумажный тест** — ворота 17 янв (`docs/paper/magic-paper.html`, сыграть с людьми).
2. Пробелы каталога `fiction.json → gaps`: превращение, полёт, копирование чужой способности.
3. Остаток О3: двуручное снижает стабильность, предметы мага, броня по свойствам.
4. Живая проверка воскрешения и антимагии в долине (`?place=valley`).

## Окружение (важно)
- Node 22.14 (а не 23.6): запускать `node --experimental-strip-types --disable-warning=ExperimentalWarning …`
  вместо `npm run …`; тесты — `… --test`.
- PowerShell 5.1 портит UTF-8 — правки русских файлов делать через Edit/Write или node-скрипты, не через `Set-Content`.
- Песочница: `.claude/launch.json` → имя `sandbox`, порт 5173. В долине блоки нужно сначала «узнать»
  (localStorage `openfw.knowledge`); на полигоне известны все.
- autocheck идёт несколько минут — запускать в фоне.
