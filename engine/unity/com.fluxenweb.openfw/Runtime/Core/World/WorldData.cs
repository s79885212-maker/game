// Загрузка данных мира — перенос src/world/load.ts. Откуда текст файлов (диск, TextAsset, StreamingAssets),
// решает DataFiles: ядро файловой системы не трогает.

using System.IO;
using OpenFW.Core;

namespace OpenFW.World
{
    public static class WorldData
    {
        /// <summary>Область вместе с поселениями (data/settlements.json): город — обычные зоны, улицы, дома и точки.</summary>
        public static Area LoadArea(DataFiles files) => Settlements.Expand(LoadAreaRaw(files), LoadSettlements(files));

        /// <summary>Только data/area.json, без поселений.</summary>
        public static Area LoadAreaRaw(DataFiles files) => Area.FromJson(files.Read("area.json"));

        /// <summary>Поселения (data/settlements.json); нет файла — null.</summary>
        public static SettlementsData LoadSettlements(DataFiles files)
        {
            try
            {
                return SettlementsData.FromJson(files.Read("settlements.json"));
            }
            catch (InvalidDataException err) when (err.InnerException is FileNotFoundException)
            {
                return null;
            }
        }

        public static TerrainParams LoadTerrainParams(DataFiles files) => TerrainParams.FromJson(files.Read("terrain.json"));

        public static PropsParams LoadProps(DataFiles files) => PropsParams.FromJson(files.Read("props.json"));

        /// <summary>Как магия меняет мир (data/effects.json).</summary>
        public static EffectsParams LoadEffects(DataFiles files) => EffectsParams.FromJson(files.Read("effects.json"));

        /// <summary>Герой, состояния, враги и лагеря (data/combat.json).</summary>
        public static CombatData LoadCombat(DataFiles files) => CombatData.FromJson(files.Read("combat.json"));

        /// <summary>Выносливость, защита, броня и усиление воина (data/warrior.json).</summary>
        public static WarriorParams LoadWarrior(DataFiles files) => WarriorParams.FromJson(files.Read("warrior.json"));

        /// <summary>Существа (data/creatures.json): виды, стада и рои — для CreaturePlacer.</summary>
        public static CreaturesData LoadCreatures(DataFiles files) => CreaturesData.FromJson(files.Read("creatures.json"));
    }
}
