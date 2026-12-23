// Предметы мага на герое (часть HeroMagic; правила — Core/Spell/Gear.cs, данные — data/magic/items.json, в песочнице — web/app.js):
// жезл и кольца надевают в гримуаре (K), посох берут как оружие. Что действует — решает оружие в руке (руки могут быть заняты).
// Надетое хранится в openfw-progress.json вместе с ростом героя.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.Spell;

namespace OpenFW.Game
{
    public partial class HeroMagic
    {
        List<string> worn = new List<string>();

        /// <summary>Что держит и носит маг и что из этого действует — и в касте, и в предпросмотре гримуара.</summary>
        public Gear Gear { get; private set; }
        /// <summary>Растёт, когда меняется оружие или предметы: подписи пересобираются по нему.</summary>
        public int GearVersion { get; private set; }

        public bool Wears(string id) => worn.Contains(id);

        /// <summary>Надеть или снять предмет; надел, а он не действует — скажет почему.</summary>
        public void ToggleItem(string id)
        {
            MageItem it = core.Kit.ItemRules.Wearable.Find(x => x.Id == id);
            if (it == null) return;
            bool off = worn.Remove(id);
            if (!off) worn.Add(id);
            RefreshGear(game.Now);
            if (off) Log.Add("Снято: " + it.Name, Palette.Info);
            else if (Gear.Items.Contains(it)) Log.Add("Надето: " + it.Name + " — " + ItemText(it), Palette.Good);
            else SayIdle();
        }

        public string ItemText(MageItem it) => Gear.Describe(it, a => core.Kit.Book.World.Aspects.TryGetValue(a, out Aspect x) ? x.Name : a);

        /// <summary>Сменилось оружие или предметы: что действует и сколько маны они хранят.</summary>
        void RefreshGear(double now)
        {
            Gear = core.Kit.GearFor(Arms.Weapon.Weapon.Id, worn);
            GearVersion++;
            RefreshPool(now);
        }

        /// <summary>Запас маны: уровень мага + мана действующих предметов.</summary>
        void RefreshPool(double now)
        {
            MagicKit kit = core.Kit;
            Pool.SetMax(kit.Pool(Mastery.Stats(Mage, kit.MasteryRules).Level, Gear.Mana).Max, now);
        }

        void SayIdle()
        {
            foreach (IdleItem x in Gear.Off) Log.Add(x.Item.Name + " не действует: " + x.Why, Palette.Warn);
        }
    }
}
