// Настройки импорта моделей из art/models (Assets/OpenFW/Models): меш читаемый (Read/Write), иначе PropBuilder
// не сольёт уровни деревьев россыпи в один меш для Terrain. Остальное — по умолчанию Unity.
// Не проверено в Unity на момент написания.
using UnityEditor;

namespace OpenFW.Import
{
    public class ModelImport : AssetPostprocessor
    {
        void OnPreprocessModel()
        {
            if (!assetPath.StartsWith(ModelLibrary.Root + "/")) return;
            ModelImporter importer = assetImporter as ModelImporter;
            if (importer != null) importer.isReadable = true;
        }
    }
}
