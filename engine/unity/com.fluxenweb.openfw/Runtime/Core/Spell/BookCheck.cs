// Проверка данных магии (перенос checkWorld/createBlockBook/checkStability из src/spell/book.ts).
// Работает по сырому JSON и собирает ВСЕ проблемы списком — теми же словами и в том же порядке, что TS
// (сверяется с build/golden/book.json). Ошибки здесь — ошибки данных: их чинит геймдизайнер.

using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using OpenFW.Core;

namespace OpenFW.Spell
{
    internal sealed class BookCheck
    {
        public const int PropMin = -2;
        public const int PropMax = 2;

        private static readonly string[] Motions = { "thrown", "pulled", "held", "spun", "blinked" };
        private static readonly string[] FailureNeeds = { "thing", "direction", "created" };
        private static readonly Regex IdPattern = new Regex("^[A-Z][A-Z0-9_]*$");

        /// <summary>Обязательные поля-строки по ступеням и допустимые значения (null — любая непустая строка).</summary>
        private static readonly Dictionary<string, (string field, string[] allowed)[]> Fields = new Dictionary<string, (string, string[])[]>
        {
            [Stages.Energy] = new[] { ("source", new[] { "pure", "natural" }), ("aspect", (string[])null) },
            [Stages.Object] = new[] { ("kind", new[] { "material", "shape", "state", "world" }) },
            [Stages.Phenomenon] = new[] { ("group", new[] { "motion", "property", "existence", "life" }) },
            [Stages.Direction] = new[] { ("aim", new[] { "self", "forward", "chosen", "weapon" }) },
            [Stages.Amplifier] = new[] { ("affects", (string[])null), ("weakName", (string[])null) },
            [Stages.Modifier] = new[] { ("adds", (string[])null) },
            [Stages.Condition] = new[] { ("kind", (string[])null) },
        };

        public readonly List<string> Problems = new List<string>();

        // То, что проверка мира узнала и что нужно проверке блоков (как поля MagicWorld в TS).
        public Json WorldProps = Json.NewObject();
        /// <summary>Вещества по id (повтор id заменяет значение, место остаётся — как Map.set).</summary>
        public readonly List<string> MaterialOrder = new List<string>();
        public readonly Dictionary<string, Json> Materials = new Dictionary<string, Json>();
        public Json Aspects = Json.NewObject();
        public Json States = Json.NewObject();
        public readonly List<string> BlockOrder = new List<string>();
        public readonly Dictionary<string, Json> ById = new Dictionary<string, Json>();
        public readonly List<Json> Blocks = new List<Json>();

        private void P(string text) => Problems.Add(text);

        private static bool In(Json key, Json obj) => obj.Has(Js.Str(key));
        private bool HasMaterial(Json id) => id.IsString && Materials.ContainsKey(id.AsString);
        private static bool NotNonEmptyString(Json v) => !v.IsString || v.Count == 0;
        private static string Join(IEnumerable<string> list) => string.Join(", ", list);

        /// <summary>Свойства — известные ключи, целые ступени от −2 до +2; delta — сдвиги (в пределах ±4).</summary>
        private void CheckProps(Json props, Json known, string where, bool delta = false)
        {
            if (!props.IsObject)
            {
                P($"{where}: свойства — объект {{ свойство: ступень }}");
                return;
            }
            int lim = delta ? PropMax - PropMin : PropMax;
            foreach (var kv in props.Entries)
            {
                if (!known.Has(kv.Key)) P($"{where}: свойства «{kv.Key}» нет в materials.json → props");
                else if (!kv.Value.IsInteger || System.Math.Abs(kv.Value.AsNumber) > lim) P($"{where}: {kv.Key} — целое от {-lim} до {lim}");
            }
        }

        public void CheckWorld(Json raw)
        {
            var props = raw["props"].IsObject ? raw["props"] : Json.NewObject();
            WorldProps = props;
            if (props.Count == 0) P("materials.json: нет props");
            foreach (var kv in props.Entries)
            {
                var p = kv.Value;
                if (!p["name"].IsString || !p["low"].IsArray || p["low"].Count != 2 || !p["high"].IsArray || p["high"].Count != 2)
                    P($"materials.json, свойство {kv.Key}: нужны name, low [2 слова], high [2 слова]");
            }

            var list = raw["materials"].IsArray ? raw["materials"].Items : new List<Json>();
            foreach (var m in list)
            {
                var where = $"materials.json, {(m["id"].IsNullish ? "?" : Js.Str(m["id"]))}";
                if (NotNonEmptyString(m["id"]))
                {
                    P($"{where}: нет id");
                    continue;
                }
                var id = m["id"].AsString;
                if (Materials.ContainsKey(id)) P($"{where}: такой id уже есть");
                if (NotNonEmptyString(m["name"])) P($"{where}: нет name");
                CheckProps(m["props"], props, where);
                if (!m["responses"].IsArray) P($"{where}: responses — список (можно пустой)");
                if (!Materials.ContainsKey(id)) MaterialOrder.Add(id);
                Materials[id] = m;
            }
            if (!Materials.ContainsKey("nothing")) P("materials.json: нужно вещество nothing — «исчезло»");

            foreach (var id in MaterialOrder)
            {
                var m = Materials[id];
                var responses = m["responses"].Items;
                for (int i = 0; i < responses.Count; i++)
                {
                    var r = responses[i];
                    var where = $"materials.json, {id}, ответ {i + 1}";
                    if (!r["when"].IsObject || r["when"].Count == 0) P($"{where}: when — {{ свойство: {{ min/max }} }}");
                    else
                    {
                        foreach (var kv in r["when"].Entries)
                        {
                            if (!props.Has(kv.Key)) P($"{where}: свойства «{kv.Key}» нет");
                            var c = kv.Value;
                            if (!c.IsObject || (!c["min"].IsNumber && !c["max"].IsNumber)) P($"{where}: у {kv.Key} нужен min или max");
                        }
                    }
                    if (!r["becomes"].IsUndefined && !HasMaterial(r["becomes"])) P($"{where}: вещества «{Js.Str(r["becomes"])}» нет");
                    if (r["becomes"].IsUndefined && !Js.Truthy(r["adds"]) && !Js.Truthy(r["removes"])) P($"{where}: нужен becomes, adds или removes");
                    if (NotNonEmptyString(r["text"])) P($"{where}: нет text");
                }
            }

            Aspects = raw["aspects"].IsObject ? raw["aspects"] : Json.NewObject();
            foreach (var kv in Aspects.Entries)
            {
                var a = kv.Value;
                if (!HasMaterial(a["material"])) P($"materials.json, аспект {kv.Key}: вещества «{Js.Str(a["material"])}» нет");
                if (!a["natural"].IsBool) P($"materials.json, аспект {kv.Key}: natural — true или false (встречается ли в природе)");
                if (!a["affinity"].IsUndefined && !a["affinity"].IsArray) P($"materials.json, аспект {kv.Key}: affinity — список явлений");
                CheckProps(a["adds"].IsNullish ? Json.NewObject() : a["adds"], props, $"materials.json, аспект {kv.Key}", true);
            }

            var mixes = raw["mixes"].IsArray ? raw["mixes"].Items : new List<Json>();
            for (int i = 0; i < mixes.Count; i++)
            {
                var x = mixes[i];
                var where = $"materials.json, смесь {i + 1}";
                if (!x["of"].IsArray || x["of"].Count != 2 || !x["of"].Items.All(HasMaterial)) P($"{where}: of — два известных вещества");
                if (!HasMaterial(x["makes"])) P($"{where}: вещества «{Js.Str(x["makes"])}» нет");
                if (!x["adds"].IsUndefined) CheckProps(x["adds"], props, where, true);
            }

            var carry = raw["carry"].IsArray ? raw["carry"].Items : new List<Json>();
            foreach (var k in carry) if (!In(k, props)) P($"materials.json, carry: свойства «{Js.Str(k)}» нет");

            States = raw["states"].IsObject ? raw["states"] : Json.NewObject();
            foreach (var id in MaterialOrder)
            {
                foreach (var r in Materials[id]["responses"].Items)
                {
                    foreach (var s in new[] { r["adds"], r["removes"] })
                        if (Js.Truthy(s) && !In(s, States)) P($"materials.json, {id}: состояния «{Js.Str(s)}» нет в states");
                }
            }
        }

        public void CheckBlocks(Json raw)
        {
            var list = raw["blocks"].IsArray ? raw["blocks"].Items : new List<Json>();
            if (list.Count == 0) P("blocks.json: нет списка blocks");

            for (int code = 0; code < list.Count; code++)
            {
                var item = list[code];
                var where = $"blocks.json, {(item["id"].IsNullish ? $"запись {code + 1}" : Js.Str(item["id"]))}";
                if (!item["id"].IsString || !IdPattern.IsMatch(item["id"].AsString))
                {
                    P($"{where}: id — заглавные латинские буквы, цифры и _");
                    continue;
                }
                var id = item["id"].AsString;
                var stage = item["stage"];
                string st = stage.IsString ? stage.AsString : null;
                if (ById.ContainsKey(id)) P($"{where}: такой id уже есть");
                if (st == null || !Stages.All.Contains(st)) P($"{where}: stage — одно из {Join(Stages.All)}");
                if (NotNonEmptyString(item["name"])) P($"{where}: нет name");
                if (NotNonEmptyString(item["text"])) P($"{where}: нет text");
                if (!item["cost"].IsNumber || item["cost"].AsNumber < 0) P($"{where}: cost — число ≥ 0");
                if (st != null && Fields.TryGetValue(st, out var fields))
                {
                    foreach (var (field, allowed) in fields)
                    {
                        var v = item[field];
                        if (NotNonEmptyString(v)) P($"{where}: нет {field}");
                        else if (allowed != null && !allowed.Contains(v.AsString)) P($"{where}: {field} — одно из {Join(allowed)}");
                    }
                }
                // Связи с миром.
                if (st == Stages.Energy && !In(item["aspect"], Aspects)) P($"{where}: аспекта «{Js.Str(item["aspect"])}» нет в materials.json → aspects");
                // Природная энергия берётся из мира — только то, что в нём встречается (vision §3).
                if (st == Stages.Energy && item["source"].AsString == "natural")
                {
                    var nat = Aspects[Js.Str(item["aspect"])]["natural"];
                    if (nat.IsBool && !nat.AsBool)
                        P($"{where}: природная энергия аспекта «{Js.Str(item["aspect"])}» невозможна — его нет в природе (сделайте её чистой)");
                }
                if (st == Stages.Object && item["kind"].AsString == "material" && !HasMaterial(item["material"]))
                    P($"{where}: material — вещество из materials.json");
                if (st == Stages.Object && item["kind"].AsString == "shape" && NotNonEmptyString(item["shape"])) P($"{where}: нет shape");
                if (st == Stages.Condition)
                {
                    if (!item["metMul"].IsNumber || item["metMul"].AsNumber <= 0) P($"{where}: metMul — число > 0");
                    if (!item["missMul"].IsNumber || item["missMul"].AsNumber <= 0) P($"{where}: missMul — число > 0: несработавшее условие ослабляет, но не до нуля");
                    var req = item["requires"];
                    if (!req.IsUndefined)
                    {
                        if (!req.IsObject) P($"{where}: requires — {{ свойство: {{ min/max }} }}");
                        else foreach (var k in req.Keys) if (!WorldProps.Has(k)) P($"{where}: свойства «{k}» нет");
                    }
                }
                if (st == Stages.Phenomenon)
                {
                    var e = item["effect"];
                    if (!e.IsObject || (!Js.Truthy(e["props"]) && !Js.Truthy(e["motion"]) && !Js.Truthy(e["adds"]))) P($"{where}: effect — props, motion или adds");
                    else
                    {
                        if (!e["props"].IsUndefined) CheckProps(e["props"], WorldProps, where, true);
                        if (!e["motion"].IsUndefined && !(e["motion"].IsString && Motions.Contains(e["motion"].AsString)))
                            P($"{where}: motion — одно из {Join(Motions)}");
                    }
                }
                foreach (var s in new[] { st == Stages.Modifier ? item["adds"] : Json.Undefined, st == Stages.Phenomenon ? item["effect"]["adds"] : Json.Undefined })
                    if (Js.Truthy(s) && !In(s, States)) P($"{where}: состояния «{Js.Str(s)}» нет в materials.json → states");
                if (!item["high"].IsUndefined && !item["high"].IsBool) P($"{where}: high — true или нет поля");

                Blocks.Add(item);
                if (!ById.ContainsKey(id)) BlockOrder.Add(id);
                ById[id] = item;
            }
        }

        public void CheckRules(Json rules)
        {
            var m = rules["mana"];
            if (!Js.Truthy(m) || !m["min"].IsNumber || !m["max"].IsNumber || !m["default"].IsNumber
                || m["min"].AsNumber <= 0 || m["min"].AsNumber > m["default"].AsNumber || m["default"].AsNumber > m["max"].AsNumber)
                P("rules.json: mana — числа 0 < min ≤ default ≤ max");
            var l = rules["levels"];
            if (!Js.Truthy(l) || !l["min"].IsInteger || !l["max"].IsInteger || l["min"].AsNumber >= 0 || l["max"].AsNumber <= 0)
                P("rules.json: levels — целые min < 0 < max");
            var env = rules["environment"];
            if (!Js.Truthy(env) || !new[] { "pureBasePowerMul", "pureNearPowerMul", "naturalNearCostMul", "naturalAbsentCostMul" }.All(k => env[k].IsNumber && env[k].AsNumber > 0))
                P("rules.json: environment — pureBasePowerMul, pureNearPowerMul, naturalNearCostMul, naturalAbsentCostMul > 0");
            foreach (var kv in Aspects.Entries)
            {
                foreach (var id in AffinityIds(kv.Value["affinity"]))
                {
                    if (!ById.TryGetValue(id, out var b) || b["stage"].AsString != Stages.Phenomenon) P($"materials.json, аспект {kv.Key}: affinity — «{id}» не явление");
                }
            }
            void Need(string path, System.Func<double, bool> ok, string what)
            {
                var v = rules;
                foreach (var k in path.Split('.')) v = v[k];
                if (!v.IsNumber || !ok(v.AsNumber)) P($"rules.json: {path} — {what}");
            }
            Need("power.base", v => v > 0, "число > 0");
            Need("power.manaExp", v => v > 0 && v <= 1, "от 0 до 1 (больше маны — сильнее, но с отдачей)");
            Need("power.perLevel", v => v > 0, "число > 0");
            Need("power.weakFloor", v => v > 0 && v < 1, "от 0 до 1");
            Need("power.affinityMul", v => v >= 1, "число ≥ 1");
            Need("scale.perLevel", v => v > 0, "число > 0");
            Need("scale.floor", v => v > 0 && v < 1, "от 0 до 1");
            Need("cost.pureCreateMul", v => v >= 1, "число ≥ 1");
            Need("cost.weakenDiscountPerLevel", v => v >= 0 && v < 1, "от 0 до 1");
            Need("cost.maxDiscount", v => v >= 0 && v < 1, "от 0 до 1");
            Need("mastery.powerBonus", v => v >= 0, "число ≥ 0");
            Need("mastery.costDiscount", v => v >= 0 && v < 1, "от 0 до 1");
            Need("mastery.speedBonus", v => v >= 0 && v < 1, "от 0 до 1");
            Need("castTime.base", v => v >= 0, "число ≥ 0");
            Need("castTime.perBlock", v => v >= 0, "число ≥ 0");
        }

        /// <summary>for (const id of a.affinity ?? []) — список, а строка перебирается по буквам, как в JS.</summary>
        private static IEnumerable<string> AffinityIds(Json affinity)
        {
            if (affinity.IsArray) return affinity.Items.Select(Js.Str);
            if (affinity.IsString) return affinity.AsString.Select(c => c.ToString());
            return Enumerable.Empty<string>();
        }

        public void CheckStability(Json raw)
        {
            var p = raw["penalties"].IsNullish ? Json.NewObject() : raw["penalties"];
            foreach (var k in new[] { "freeBlocks", "perBlock", "perPositiveLevel", "perNegativeLevel", "unmastered", "weakMage", "pureAbsent", "perExtraManaStep", "perWorldPhenomenon" })
                if (!p[k].IsNumber) P($"stability.json: penalties.{k} — число");
            if (p["perNegativeLevel"].IsNumber && p["perNegativeLevel"].AsNumber > 0) P("stability.json: perNegativeLevel ≤ 0 — минус стабилизирует");
            if (!p["oddities"].IsObject) P("stability.json: penalties.oddities — { код: штраф }");
            if (!(Js.ToNumber(p["high"]["minLevel"]) >= 0) || !p["high"]["perLevelBelow"].IsNumber) P("stability.json: penalties.high — { minLevel, perLevelBelow }");
            if (!(Js.ToNumber(p["hands"]["busy"]) >= 0)) P("stability.json: penalties.hands — { busy ≥ 0 } (обе руки заняты оружием)");

            var failures = raw["failures"].IsArray ? raw["failures"].Items : new List<Json>();
            if (failures.Count == 0) P("stability.json: нет failures");
            if (!failures.Any(f => f["needs"].IsArray && f["needs"].Count == 0)) P("stability.json: нужен хотя бы один сбой без needs — он подходит любому заклинанию");
            for (int i = 0; i < failures.Count; i++)
            {
                var f = failures[i];
                var where = $"stability.json, сбой {(f["id"].IsNullish ? (i + 1).ToString() : Js.Str(f["id"]))}";
                if (!f["id"].IsString || !f["name"].IsString || !f["text"].IsString) P($"{where}: нужны id, name, text");
                if (!f["weight"].IsNumber || f["weight"].AsNumber <= 0) P($"{where}: weight > 0");
                if (!f["powerMul"].IsNumber || f["powerMul"].AsNumber < 0) P($"{where}: powerMul ≥ 0");
                if (!f["costMul"].IsUndefined && (!f["costMul"].IsNumber || f["costMul"].AsNumber < 1)) P($"{where}: costMul ≥ 1");
                if (!f["needs"].IsArray || f["needs"].Items.Any(n => !(n.IsString && FailureNeeds.Contains(n.AsString))))
                    P($"{where}: needs — из {Join(FailureNeeds)}");
            }
        }

        public void CheckStagesPresent()
        {
            foreach (var stage in new[] { Stages.Energy, Stages.Object, Stages.Phenomenon, Stages.Direction })
                if (!Blocks.Any(b => b["stage"].AsString == stage)) P($"blocks.json: нет ни одного блока ступени {stage}");
        }
    }
}
