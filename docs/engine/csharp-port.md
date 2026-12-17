# Перенос игры на C# (Unity 6): план и промт

Написано 13 дек 2026. Решение автора: «по немногу уже надо переходить на язык движка». Этот файл — задание для
сессии Claude Code, которая ведёт перенос, и памятка, где мы. Сначала прочитать `CLAUDE.md`, потом
`docs/engine/unity-status.md` и README пакета `engine/unity/com.fluxenweb.openfw/README.md`.

## Где мы

| Часть | TypeScript (эталон) | Unity (C#) |
|---|---|---|
| Долина: рельеф, вода, объекты, модели, дома | `src/world/terrain.ts`, `props.ts` → выгрузка `build/terrain/` | ✅ импорт `Editor/`, проверен на Mac (кроме моделей окружения и домов 12–13 дек) |
| Герой: шаг, прыжок, лазание | `src/world/walk.ts` | ✅ `Runtime/HeroController.cs` |
| Вид мира (cel-shading, трава, вода, небо) | `data/look.json` | ✅ `Shaders/`, `Runtime/ValleyLook.cs` |
| **Магия — ядро**: проверка данных, разбор, шаги, цена, сила, стабильность, сбой, генератор | `src/spell/` `book`, `parse`, `run`, `cast` | ✅ `Runtime/Core/Spell/` — 13 дек, совпадает с golden (dotnet; в Unity ещё не открывалось) |
| **Магия — остальное**: мастерство, уровень мага, получение блоков, мир, призыв, зачарование, оружие, предметы, мана воина, рост, запас маны, перевод для сцены, kit | `src/spell/` (остальные модули) | ✅ `Runtime/Core/Spell/` — 16 дек, совпадает с golden (dotnet; в Unity ещё не открывалось) |
| **Мир и бой**: защита и выносливость, здоровье, враги и ИИ, союзники, магия на земле, головоломки | `src/world/` (combat, enemies, defense, hero, allies, effects, status, puzzles, walk) | ✅ `Runtime/Core/World/` — 17 дек, совпадает с golden (dotnet; в Unity ещё не открывалось) |
| **Интерфейс и показ**: гримуар, слоты, оружие и приёмы, эффекты из `visual.json`, ярость | `web/` | ❌ |

Все числа — в `data/*.json`: C# читает те же файлы (выгрузкой или напрямую), своих чисел не заводит.

### Сделано 13 дек (шаги 1–2, первая часть)

- **Решение автора по .NET:** писать сразу под Unity 6 — C# 9, `netstandard2.1` (ограничение C# 5 для ядра снято).
  На этой Windows-машине стоит .NET SDK 10.0.405 (LTS до ноя 2028) в `C:\Users\User\.dotnet` без прав администратора
  и без PATH: `~/.dotnet/dotnet.exe test engine/dotnet/OpenFW.Core.Tests`. На новом компьютере — поставить .NET SDK 10 обычным
  установщиком.
- **Golden:** `npm run golden` (`tools/golden.ts` + `tools/golden/`) → `build/golden/spell.json` (~700 цепочек: странные записи,
  строки из `tests/`, таблицы `reports/spell-autocheck.md`, все `chain` из `area.json`, `combat.json`, `magic/learning.json`,
  `magic/fiction.json`, `magic/paper.json`, перебор блоков, 300 случайных по seed; × окружение рядом/без аспекта × опции:
  мастерство, контроль, seed, оружие и предметы через `kit.gear`, штраф готового, уровень, запас маны; у условий — `conditionMul`
  по четырём целям; первые числа генератора по seed) и `build/golden/book.json` (порча данных → текст ошибки проверки).
  Отчёт автопроверки в `.gitignore` — нет его, эти цепочки просто не попадут.
- **Ядро C#:** `engine/unity/com.fluxenweb.openfw/Runtime/Core/` — сборка `OpenFW.Core.asmdef` (`noEngineReferences: true`).
  `Json/` — своё JSON-дерево (порядок ключей, `undefined`, без пакетов), `Js` — округление `Math.round`, числа в тексте как
  `String(x)`, `>>> 0`, правдивость; `DataFiles` — чтение `data/*.json` (с диска или из ресурсов игры). `Spell/` — `Types`,
  `Props`, `BookCheck` + `Book`, `ParsedSpell` + `Parse`, `SpellRun` + `Run`, `SpellCast` + `Cast`, `Rng`.
- **Сборка и тесты без Unity:** `engine/dotnet/OpenFW.Core` (исходники пакета по ссылке, предупреждения — ошибки) и
  `engine/dotnet/OpenFW.Core.Tests` (NUnit): генератор — бит в бит, разбор, выполнение, каст, условие, ошибки данных — с golden.
  **Итог 13 дек:** сборка — 0 ошибок, 0 предупреждений; 25 тестов зелёные: разбор и выполнение 1170/1170, каст с условиями
  4894/4894, ошибки данных 27/27, генератор 8/8. Сверка проверена порчей golden (число, текст, запись, генератор на 1e-12) —
  все четыре расхождения пойманы.
- Найдено в эталоне: в `src/spell/run.ts` у `AIM_TEXT` не было `weapon`, у `MOTION_TEXT` — `spun` и `blinked`, поэтому в событиях
  бывало «направлено undefined». Исправлено 16 дек в TS и C#.
- Найдено переносом: в `src/spell/book.ts` сообщение проверки `rules.json` было пустым (`rules.json:  — `) — исправлено
  на `rules.json: путь — что нужно`.

### Сделано 16 дек (шаг 2 целиком: вся магия)

Вход для игры — `MagicKit.Load(DataFiles)`: читает и проверяет все данные, дальше `Cast`, `Impact`, `ForEnemy`, `Arm`, `GearFor`, `Pool`.

| TypeScript | C# (`Runtime/Core/Spell/`) |
|---|---|
| `mastery.ts` | `MasteryTypes`, `Mastery` |
| `growth.ts` | `Growth` |
| `caster.ts` | `Caster` |
| `world.ts` | `MagicWorldRules` (данные и проверка), `SpellEffects` (след, урон, подчинение, остановка, антимагия, воскрешение) |
| `summon.ts` | `Summoning` |
| `weapon.ts`, `weapon-mastery.ts` | `WeaponTypes`, `Weapons`, `ArmsMastery` |
| `enchant.ts`, `inner.ts`, `gear.ts` | `Enchanting`, `Inner`, `Gear` |
| `learning.ts` | `LearningRules` (данные, проверка, состояние), `Learning` (действия) |
| `scene.ts` | `SceneTypes`, `Scene` |
| `kit.ts`, `load.ts` | `MagicKit` |
| общие помощники | `DataCheck` (проверка данных словами TS, `Calc` — округления) |

- **Имена.** `world.ts` стал `SpellEffects`: `OpenFW.World` уже занято пространством имён мира. `Summon` — само существо, `Summoning` — правила призыва.
- **Сохранения.** `MageState`, `GrowthState`, `KnowledgeState`, `ArmsMastery` пишут и читают JSON (`ToJson`, `FromJson`) того же вида,
  что веб-песочница; тесты сохраняют и загружают состояние посреди истории.
- **Golden.** У каждого каста в `spell.json` — `scene` и `inWorld` (`tools/golden/scene.ts`). Новый `magic.json`: оружие, приёмы, зачарование,
  мана воина, предметы и руки (`arms.ts`), длинные истории по seed — мастерство, рост, запас маны, знания (`stories.ts`), порча остальных
  файлов данных (`data-errors.ts`).
- **Итог:** 47 тестов C# зелёные; сцена 3670/3670, мир 3049/3049, мастерство 1988/1988, оружие 1111/1111, рост 2711/2711, ошибки данных
  35/35. Сверка проверена: 11 порч golden (по одной на раздел) и две сломанные правила в C# — всё поймано.
- **Не проверено:** в Unity сборка не открывалась. Расход маны воина в секунду и усиление тела (`innerDrain`, `innerBody`) живут в
  `src/world/defense.ts` — переедут с боем.

### Сделано 16–17 дек (шаг 3: мир и бой)

Вход для игры — `Combat` + `CombatTools.From(kit, ground, defense, guard)`; данные — `WorldData.LoadEffects`, `LoadCombat`, `LoadWarrior`.
Порядок одного кадра (земля → бой → существа) — в `engine/dotnet/OpenFW.Core.Tests/FightPlayer.cs`, так же его вызывать в Unity.

| TypeScript | C# (`Runtime/Core/World/`) |
|---|---|
| `status.ts` | `States` (и `Status`) |
| `defense.ts` | `WarriorParams` (данные, проверка, мана воина), `Defense` |
| `hero.ts` | `Hero` |
| `effects.ts` | `EffectsParams` (данные и проверка), `GroundMagic` + `GroundMagic.Cast`, `GroundCells` |
| `walk.ts` | `Walker` (правило шага), `WalkGrid` (поиск путей) |
| `enemies.ts` | `EnemyTypes`, `Enemies` + `Enemies.Think` |
| `allies.ts` | `Allies` |
| `combat.ts` | `CombatData` (данные и проверка), `CombatEvents`, `Combat` |
| `puzzles.ts` | `Puzzles` |

- **Не переносим** `routes.ts`, `findTraps`, `mergeOverlays`: это проверка данных (`npm run walk`), а не игра.
- **Память.** Сроки состояний земли хранятся только для изменённых клеток, а не массивами на всю карту 2 × 2 км (экономия ~100 МБ).
- **Цели существ** (`AllyTarget`) — одни и те же объекты из кадра в кадр: во время замаха существо смотрит на запомненную цель.
- **Golden:** `npm run golden:combat` → `build/golden/combat.json` (`tools/golden-combat.ts` + `tools/golden/`): ходьба и пути, магия на земле,
  состояния, защита, герой, заклинания врагов, 22 боя по шагам, существа, головоломки, порча данных. Тесты — `CombatGoldenTests*.cs`.
- **Итог:** 12 тестов, всё совпало: бои 9820/9820 шагов, ходьба 7596/7596, защита 1500/1500, существа 1504/1504, герой 1400/1400.
  Всего тестов C# — 59. Сверка проверена порчей: каждый из 11 разделов эталона и 8 сломанных правил C# — всё поймано (две поломки
  сначала прошли — щит у врага и предел прыжка, — для них в эталон добавлены случаи).
- **Не проверено:** в Unity сборка не открывалась; `HeroController` пока ходит по своему правилу, а не по `Walker` ядра.

### Дальше

1. **Игра в Unity** (шаг 4 из «Порядка») — поверх готового ядра.
2. Проверить на Mac: пакет с `Runtime/Core/` компилируется в Unity 6 (0 ошибок в Console), `OpenFW.Core` видна в
   Assembly Definitions.

## Как переносим

1. **TypeScript — эталон, пока перенос не закончен.** Правила меняются сначала в TS (там тесты, `spell:autocheck`,
   бумажный тест), потом в C#. Веб-песочница остаётся полигоном для идей.
2. **Проверка совпадения (golden-файлы).** Скрипт `tools/golden.ts` выгружает случаи в `build/golden/*.json`:
   запись заклинания + опции (мастерство, контроль, seed, окружение, оружие, предметы) → цена, сила, стабильность,
   сбой, шаги `run`, странности, след в мире. Тесты C# читают те же случаи и сравнивают (числа — с допуском 1e-6).
   Случаи — из `tests/`, `reports/spell-autocheck.md` (перекосы), решений головоломок и заклинаний врагов.
   После любого изменения магии: `npm test`, выгрузить golden, прогнать тесты C#.
3. **Ядро — чистый C# без UnityEngine**, отдельная сборка (`Runtime/Core/`, свой `.asmdef` без ссылок на движок,
   `noEngineReferences: true`), как `src/spell/` и `src/world/` без привязки к движку. Unity-часть (MonoBehaviour,
   ввод, показ) — поверх ядра. Детерминизм: тот же генератор случайных чисел по seed, что в TS (перенести 1:1).
4. **Малыми шагами, каждый шаг — проверяемый результат.** Комментарии — на русском, маленькие файлы, как в TS.

## Порядок

1. **Подготовка.** `tools/golden.ts` + первые случаи; каркас сборки ядра; способ запускать тесты C# без Unity
   (см. «Открытые решения»).
2. **Ядро магии:** `types`, `book` (проверка данных), `parse`, `run`, `cast` → совпадение с golden.
   Потом `mastery`, `learning`, `world` (след, метки, урон), `weapon`, `enchant`, `gear`, `inner`, `growth`, `summon`, `kit`.
3. **Мир и бой:** `status`, `defense`, `hero`, `effects`, `enemies`, `allies`, `combat`, `puzzles` → golden по сценам
   (шаг времени → события боя).
4. **Игра в Unity:** каст по клавишам и слоты, гримуар (UI Toolkit), оружие и приёмы, эффекты из `visual.json`
   (частицы, Shader Graph/VFX — один материал на вид, без «эффектов под заклинание»), враги в сцене, мана и HUD,
   ярость воина (`warrior.json → inner.look`).
5. **Хвосты Unity:** уровни подробности домов (LODGroup из `buildings/houses/lod/*_lod1/_lod2`), проверка моделей
   и домов на Mac, повторный замер к/с (`docs/world/performance.md`).

## Открытые решения (спросить автора, не решать самому)

- ~~**.NET SDK.**~~ Решено 13 дек: «сразу под Unity и под будущую цель» — ядро на C# 9 (`netstandard2.1`), .NET SDK 10
  поставлен, тесты — `dotnet test` (см. «Сделано 13 дек»). Правило C# 5 в `CLAUDE.md` заменено на C# 9 для всего пакета.
- Когда «замораживать» веб-песочницу (после того, как Unity её догонит — к воротам 11 апр?).

## Правила

- Не коммитить, не пушить, не делать PR и merge — это делает автор. Не переключать ветки: работа идёт в той же
  папке, где лежит незакоммиченная работа автора.
- Ворота плана: бумажный тест 17 янв может поменять правила магии — поэтому golden, а не ручная сверка.
- Unity у автора на Mac; здесь (Windows) Unity нет — всё, что нельзя проверить без редактора, записывать в
  `docs/engine/unity-status.md` как «проверить на Mac».
