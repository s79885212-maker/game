// Сохранение роста героя на диск: мастерство заклинаний, мастерство оружия, стиль и тело — один json в persistentDataPath.
// Правила и защита от мусора — Core/Spell/ProgressSave.cs (dotnet test); здесь только файл. Не бросает исключений:
// игра не должна упасть из-за испорченного файла (он просто не берётся).
using System;
using System.IO;
using UnityEngine;
using OpenFW.Spell;

namespace OpenFW.Game
{
    public static class ProgressStore
    {
        public static string FilePath => Path.Combine(Application.persistentDataPath, "openfw-progress.json");

        /// <summary>Прочитать сохранение; нет файла или он испорчен — новый герой.</summary>
        public static ProgressSave Load(MagicKit kit)
        {
            try
            {
                string path = FilePath;
                return ProgressSave.Read(File.Exists(path) ? File.ReadAllText(path) : null, kit);
            }
            catch (Exception e)
            {
                Debug.LogWarning("[OpenFW] Рост героя не прочитан, начинаем с нуля: " + e.Message);
                return ProgressSave.Fresh(kit);
            }
        }

        /// <summary>Записать текст (сперва во временный файл, потом на место — оборванная запись не губит старую). true — записано.</summary>
        public static bool Save(string text)
        {
            try
            {
                string path = FilePath, tmp = path + ".tmp";
                File.WriteAllText(tmp, text);
                if (File.Exists(path)) File.Delete(path);
                File.Move(tmp, path);
                return true;
            }
            catch (Exception e)
            {
                Debug.LogWarning("[OpenFW] Рост героя не сохранён: " + e.Message);
                return false;
            }
        }
    }
}
