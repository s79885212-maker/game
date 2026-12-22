// Сохранение гримуара на диск: сборка, сохранённые заклинания, слоты и знания мага — один json в persistentDataPath.
// Читает и пишет не бросая исключений: игра не должна упасть из-за испорченного файла (он просто не берётся).
using System;
using System.IO;
using UnityEngine;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Game
{
    public static class GrimoireStore
    {
        public static string FilePath => Path.Combine(Application.persistentDataPath, "openfw-grimoire.json");

        /// <summary>Прочитать сохранение; нет файла или он испорчен — гримуар как был. knowledge: false — знания не брать.</summary>
        public static void Load(Grimoire g, bool knowledge)
        {
            try
            {
                string path = FilePath;
                if (!File.Exists(path)) return;
                g.Load(JsonReader.Parse(File.ReadAllText(path)), knowledge);
            }
            catch (Exception e)
            {
                Debug.LogWarning("[OpenFW] Гримуар не прочитан, начинаем с нуля: " + e.Message);
            }
        }

        /// <summary>Записать: сперва во временный файл, потом на место — оборванная запись не губит старую.</summary>
        public static void Save(Grimoire g)
        {
            try
            {
                string path = FilePath, tmp = path + ".tmp";
                File.WriteAllText(tmp, g.ToJson().ToString());
                if (File.Exists(path)) File.Delete(path);
                File.Move(tmp, path);
                g.MarkSaved();
            }
            catch (Exception e)
            {
                Debug.LogWarning("[OpenFW] Гримуар не сохранён: " + e.Message);
            }
        }
    }
}
