// Данные выносливости, защиты и маны воина (data/warrior.json) — типы, проверка и чтение; перенос начала src/world/defense.ts.
// Правила — Defense.cs и WarriorInner ниже.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    public sealed class ArmorDef
    {
        public string Id, Name;
        /// <summary>Множители: физический урон, скорость ходьбы, рост выносливости.</summary>
        public double Physical, Move, StaminaRegen;
        /// <summary>Свойства ступенями −2…+2: из них метки, и броня реагирует на магию; null — свойств нет.</summary>
        public Props Props;

        public static ArmorDef FromJson(Json j)
        {
            var a = new ArmorDef { Id = j["id"].AsString, Name = j["name"].AsString, Physical = JsonGet.Num(j["physical"]), Move = JsonGet.Num(j["move"]), StaminaRegen = JsonGet.Num(j["staminaRegen"]) };
            if (j["props"].IsObject)
            {
                a.Props = new Props();
                foreach (var kv in j["props"].Entries) if (kv.Value.IsNumber) a.Props[kv.Key] = (int)kv.Value.AsNumber;
            }
            return a;
        }
    }

    /// <summary>Чем включённое усиление воина помогает телу.</summary>
    public sealed class BodyBoost
    {
        /// <summary>Множители: рост выносливости, физический урон, скорость.</summary>
        public double StaminaRegen = 1, Physical = 1, Move = 1;
        /// <summary>Сколько здоровья в секунду возвращается сверх обычного (и в бою — без паузы).</summary>
        public double Hp;
    }

    /// <summary>Ярость — как усиление выглядит (warrior.json → inner.look); рисует игра.</summary>
    public sealed class RageLook
    {
        public string Color, Core;
        public int Embers;
        public double EmberSize, Rise, Radius, Height, Aura, Pulse, Fade, MaxGlow;
    }

    /// <summary>Взмах клинка (warrior.json → strikeLook.slash): светлая дуга шириной приёма, гаснет за Time с.</summary>
    public sealed class SlashLook
    {
        /// <summary>Внутренний и внешний край дуги — доли дальности приёма.</summary>
        public double From, To;
        /// <summary>Высота над ногами, м; наклон, рад.</summary>
        public double Height, Tilt;
        public double Time, Opacity;
        public int Segments;
        /// <summary>Цвет, если нет ни зачарования, ни свечения оружия.</summary>
        public string Color;
    }

    /// <summary>Стрела (warrior.json → strikeLook.arrow): линия от мага к цели.</summary>
    public sealed class ArrowLook
    {
        public double Height, Time, Opacity;
    }

    /// <summary>Усиление за шаг: горит ли ещё, сколько маны ушло, почему погасло.</summary>
    public struct InnerDrain
    {
        public bool On;
        public double Spend;
        public string Why;
    }

    /// <summary>Мана воина (этап О4): усиление по кнопке.</summary>
    public sealed class WarriorInner
    {
        public double PowerBase, PowerPerLevel;
        /// <summary>Сколько маны в секунду тратит включённое усиление.</summary>
        public double Drain;
        /// <summary>Удар под усилением — Spell.Inner.Empower.</summary>
        public InnerStrike Strike;
        public double BodyMove, BodyHp, BodyStaminaRegen, BodyPhysical, BodyPhysicalFloor;
        public RageLook Look;

        /// <summary>Сила маны воина: растёт с уровнем тела (growth.json → body).</summary>
        public double Power(double bodyLevel) => PowerBase + PowerPerLevel * Math.Max(0, bodyLevel);

        /// <summary>Чем включённое усиление силы power помогает телу.</summary>
        public BodyBoost Body(double power) => new BodyBoost
        {
            StaminaRegen = 1 + BodyStaminaRegen * power,
            Physical = Math.Max(BodyPhysicalFloor, 1 - BodyPhysical * power),
            Move = 1 + BodyMove * power,
            Hp = BodyHp * power,
        };

        /// <summary>Усиление за dt секунд: маны хватает — тратит и держится, не хватает — выключается само.</summary>
        public InnerDrain Step(bool on, double mana, double dt)
        {
            if (!on || dt <= 0) return new InnerDrain { On = on, Why = "" };
            double cost = Drain * dt;
            if (mana < cost) return new InnerDrain { Why = "Мана кончилась — усиление воина погасло" };
            return new InnerDrain { On = true, Spend = cost, Why = "" };
        }

        public static WarriorInner FromJson(Json j)
        {
            var b = j["body"];
            var l = j["look"];
            return new WarriorInner
            {
                PowerBase = JsonGet.Num(j["power"]["base"]),
                PowerPerLevel = JsonGet.Num(j["power"]["perLevel"]),
                Drain = JsonGet.Num(j["drain"]),
                Strike = InnerStrike.FromJson(j["strike"]),
                BodyMove = JsonGet.Num(b["move"]),
                BodyHp = JsonGet.Num(b["hp"]),
                BodyStaminaRegen = JsonGet.Num(b["staminaRegen"]),
                BodyPhysical = JsonGet.Num(b["physical"]),
                BodyPhysicalFloor = JsonGet.Num(b["physicalFloor"]),
                Look = new RageLook
                {
                    Color = l["color"].AsString,
                    Core = l["core"].AsString,
                    Embers = (int)(JsonGet.OptNum(l["embers"]) ?? 0),
                    EmberSize = JsonGet.Num(l["emberSize"]),
                    Rise = JsonGet.Num(l["rise"]),
                    Radius = JsonGet.Num(l["radius"]),
                    Height = JsonGet.Num(l["height"]),
                    Aura = JsonGet.Num(l["aura"]),
                    Pulse = JsonGet.Num(l["pulse"]),
                    Fade = JsonGet.Num(l["fade"]),
                    MaxGlow = JsonGet.Num(l["maxGlow"]),
                },
            };
        }
    }

    public sealed class WarriorParams
    {
        public double StaminaMax, StaminaRegen, StaminaRegenDelay;
        public double DodgeCost, DodgeDistance, DodgeTime, DodgeInvuln, DodgeCooldown;
        /// <summary>Блок: ширина спереди (градусы), выносливость за единицу удержанного урона, скорость под блоком.</summary>
        public double BlockArc, BlockPerDamage, BlockMove;
        /// <summary>Состояние героя, когда защиту пробили (id из combat.json → states).</summary>
        public string BlockBroken;
        public double ParryWindow, ParryCost;
        /// <summary>Состояние нападающего, которого парировали.</summary>
        public string ParryStun;
        public List<string> PhysicalTags;
        public string ArmorDefault;
        public List<ArmorDef> Armor = new List<ArmorDef>();
        public WarriorInner Inner;
        public SlashLook Slash;
        public ArrowLook Arrow;

        /// <summary>Физическое ли: есть метки вещества из physicalTags (камень бьёт, огонь — нет).</summary>
        public bool IsPhysical(IEnumerable<string> tags)
        {
            foreach (var t in tags) if (PhysicalTags.Contains(t)) return true;
            return false;
        }

        public ArmorDef FindArmor(string id) => Armor.Find(a => a.Id == id);

        public static WarriorParams FromJson(Json j)
        {
            var w = new WarriorParams
            {
                StaminaMax = JsonGet.Num(j["stamina"]["max"]),
                StaminaRegen = JsonGet.Num(j["stamina"]["regen"]),
                StaminaRegenDelay = JsonGet.Num(j["stamina"]["regenDelay"]),
                DodgeCost = JsonGet.Num(j["dodge"]["cost"]),
                DodgeDistance = JsonGet.Num(j["dodge"]["distance"]),
                DodgeTime = JsonGet.Num(j["dodge"]["time"]),
                DodgeInvuln = JsonGet.Num(j["dodge"]["invuln"]),
                DodgeCooldown = JsonGet.Num(j["dodge"]["cooldown"]),
                BlockArc = JsonGet.Num(j["block"]["arc"]),
                BlockPerDamage = JsonGet.Num(j["block"]["perDamage"]),
                BlockMove = JsonGet.Num(j["block"]["move"]),
                BlockBroken = j["block"]["broken"].AsString,
                ParryWindow = JsonGet.Num(j["parry"]["window"]),
                ParryCost = JsonGet.Num(j["parry"]["cost"]),
                ParryStun = j["parry"]["stun"].AsString,
                PhysicalTags = JsonGet.Strings(j["physicalTags"]),
                ArmorDefault = j["armor"]["default"].AsString,
                Inner = WarriorInner.FromJson(j["inner"]),
                Slash = new SlashLook
                {
                    From = JsonGet.Num(j["strikeLook"]["slash"]["from"]),
                    To = JsonGet.Num(j["strikeLook"]["slash"]["to"]),
                    Height = JsonGet.Num(j["strikeLook"]["slash"]["height"]),
                    Tilt = JsonGet.Num(j["strikeLook"]["slash"]["tilt"]),
                    Time = JsonGet.Num(j["strikeLook"]["slash"]["time"]),
                    Opacity = JsonGet.Num(j["strikeLook"]["slash"]["opacity"]),
                    Segments = (int)JsonGet.Num(j["strikeLook"]["slash"]["segments"]),
                    Color = j["strikeLook"]["slash"]["color"].AsString,
                },
                Arrow = new ArrowLook
                {
                    Height = JsonGet.Num(j["strikeLook"]["arrow"]["height"]),
                    Time = JsonGet.Num(j["strikeLook"]["arrow"]["time"]),
                    Opacity = JsonGet.Num(j["strikeLook"]["arrow"]["opacity"]),
                },
            };
            foreach (var a in j["armor"]["list"].Items) w.Armor.Add(ArmorDef.FromJson(a));
            return w;
        }

        private static bool Pos(Json v) => v.IsNumber && v.AsNumber > 0;

        /// <summary>
        /// Проверка data/warrior.json: числа и ссылки на состояния и метки. props — свойства веществ
        /// (materials.json → props); null — свойства брони не проверяются. Пустой список — всё в порядке.
        /// </summary>
        public static List<string> Validate(Json w, ICollection<string> states, ICollection<string> tags, ICollection<string> props = null)
        {
            var c = new DataCheck();
            Json s = w["stamina"], d = w["dodge"], b = w["block"], p = w["parry"];
            c.Need(Pos(s["max"]) && Pos(s["regen"]) && DataCheck.Ge(s["regenDelay"], 0), "stamina: нужны max, regen > 0 и regenDelay ≥ 0");
            foreach (var f in new[] { "cost", "distance", "time", "invuln" }) c.Need(Pos(d[f]), $"dodge.{f} должен быть > 0");
            c.Need(DataCheck.Ge(d["cooldown"], 0), "dodge.cooldown ≥ 0");
            c.Need(DataCheck.Gt(b["arc"], 0) && DataCheck.Le(b["arc"], 360), "block.arc: от 0 до 360");
            c.Need(Pos(b["perDamage"]), "block.perDamage > 0");
            c.Need(b["move"].IsNumber && b["move"].AsNumber >= 0 && b["move"].AsNumber <= 1, "block.move: от 0 до 1");
            c.Need(Pos(p["window"]) && DataCheck.Ge(p["cost"], 0), "parry: window > 0, cost ≥ 0");
            foreach (var st in new[] { b["broken"], p["stun"] }) c.Need(st.IsString && states.Contains(st.AsString), $"состояния «{Js.Str(st)}» нет в combat.json → states");
            foreach (var t in w["physicalTags"].Items) c.Need(tags.Contains(Js.Str(t)), $"physicalTags: метки «{Js.Str(t)}» нет в tags.json");
            CheckArmor(c, w["armor"]["list"], props, out var ids);
            CheckInner(c, w["inner"], w["keys"]);
            CheckStrikeLook(c, w["strikeLook"]);
            var def = w["armor"]["default"];
            c.Need(def.IsString && ids.Contains(def.AsString), $"armor.default: нет брони «{Js.Str(def)}»");
            return c.Problems;
        }

        private static void CheckArmor(DataCheck c, Json list, ICollection<string> props, out HashSet<string> ids)
        {
            ids = new HashSet<string>();
            foreach (var a in list.Items)
            {
                string id = Js.Str(a["id"]);
                ids.Add(id);
                c.Need(DataCheck.Gt(a["physical"], 0) && DataCheck.Le(a["physical"], 1), $"броня {id}: physical от 0 до 1 (броня не усиливает урон)");
                c.Need(DataCheck.Gt(a["move"], 0) && DataCheck.Le(a["move"], 1) && DataCheck.Gt(a["staminaRegen"], 0) && DataCheck.Le(a["staminaRegen"], 1), $"броня {id}: move и staminaRegen от 0 до 1");
                foreach (var kv in a["props"].Entries)
                {
                    c.Need(props == null || props.Contains(kv.Key), $"броня {id}: свойства «{kv.Key}» нет в materials.json → props");
                    c.Need(kv.Value.IsInteger && Math.Abs(kv.Value.AsNumber) <= 2, $"броня {id}: {kv.Key} — ступень от −2 до 2");
                }
            }
        }

        private static void CheckStrikeLook(DataCheck c, Json look)
        {
            Json sl = look["slash"], ar = look["arrow"];
            c.Need(Pos(sl["from"]) && sl["to"].IsNumber && sl["to"].AsNumber > sl["from"].AsNumber && sl["to"].AsNumber <= 2, "strikeLook.slash: 0 < from < to ≤ 2 (доли дальности)");
            foreach (var k in new[] { "height", "time" }) c.Need(Pos(sl[k]), $"strikeLook.slash.{k} > 0");
            c.Need(DataCheck.Ge(sl["tilt"], 0) && DataCheck.Le(sl["tilt"], 1.5), "strikeLook.slash.tilt: от 0 до 1,5 рад");
            c.Need(Pos(sl["opacity"]) && DataCheck.Le(sl["opacity"], 1), "strikeLook.slash.opacity: от 0 до 1");
            c.Need(sl["segments"].IsInteger && sl["segments"].AsNumber >= 3 && sl["segments"].AsNumber <= 64, "strikeLook.slash.segments: целое от 3 до 64");
            c.Need(EffectsCheck.IsColor(sl["color"]), "strikeLook.slash.color: цвет #rrggbb");
            c.Need(Pos(ar["height"]) && Pos(ar["time"]), "strikeLook.arrow: height и time > 0");
            c.Need(Pos(ar["opacity"]) && DataCheck.Le(ar["opacity"], 1), "strikeLook.arrow.opacity: от 0 до 1");
        }

        private static void CheckInner(DataCheck c, Json i, Json keys)
        {
            Json body = i["body"], l = i["look"], s = i["strike"];
            c.Need(DataCheck.Ge(i["power"]["base"], 0) && DataCheck.Ge(i["power"]["perLevel"], 0), "inner.power: base и perLevel ≥ 0");
            c.Need(DataCheck.Ge(s["mana"], 0) && DataCheck.Ge(s["damage"], 0) && DataCheck.Ge(s["effects"], 0), "inner.strike: mana, damage, effects ≥ 0");
            c.Need(DataCheck.Gt(i["drain"], 0), "inner.drain > 0 (усиление тратит ману каждую секунду)");
            c.Need(DataCheck.Ge(body["move"], 0) && DataCheck.Ge(body["hp"], 0) && DataCheck.Ge(body["staminaRegen"], 0) && DataCheck.Ge(body["physical"], 0), "inner.body: move, hp, staminaRegen, physical ≥ 0");
            c.Need(DataCheck.Gt(body["physicalFloor"], 0) && DataCheck.Le(body["physicalFloor"], 1), "inner.body.physicalFloor: от 0 до 1 (мана не делает неуязвимым)");
            c.Need(keys["inner"].IsString, "keys.inner: клавиша маны воина");
            c.Need(EffectsCheck.IsColor(l["color"]) && EffectsCheck.IsColor(l["core"]), "inner.look: color и core — цвета #rrggbb");
            c.Need(l["embers"].IsInteger && l["embers"].AsNumber >= 0 && l["embers"].AsNumber <= 300, "inner.look.embers: целое от 0 до 300 (частицы каждый кадр)");
            foreach (var k in new[] { "emberSize", "rise", "radius", "height", "pulse", "fade", "maxGlow" }) c.Need(DataCheck.Gt(l[k], 0), $"inner.look.{k} > 0");
            c.Need(DataCheck.Ge(l["aura"], 0) && DataCheck.Le(l["aura"], 1), "inner.look.aura: от 0 до 1");
        }
    }
}
