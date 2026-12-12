// Дерево Json → текст (как JSON.stringify без отступов): для сохранений, отладки и сообщений тестов.
// Undefined в объекте пропускается, в массиве пишется null — как в JavaScript.

using System.Text;

namespace OpenFW.Core
{
    public static class JsonWriter
    {
        public static string Write(Json v)
        {
            var sb = new StringBuilder();
            Append(sb, v);
            return sb.ToString();
        }

        private static void Append(StringBuilder sb, Json v)
        {
            switch (v.Kind)
            {
                case JsonKind.Undefined:
                case JsonKind.Null:
                    sb.Append("null");
                    break;
                case JsonKind.Bool:
                    sb.Append(v.AsBool ? "true" : "false");
                    break;
                case JsonKind.Number:
                    sb.Append(v.IsNumber ? Js.NumberToString(v.AsNumber) : "null");
                    break;
                case JsonKind.String:
                    Quote(sb, v.AsString);
                    break;
                case JsonKind.Array:
                    sb.Append('[');
                    for (int i = 0; i < v.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        Append(sb, v[i]);
                    }
                    sb.Append(']');
                    break;
                case JsonKind.Object:
                    sb.Append('{');
                    bool first = true;
                    foreach (var kv in v.Entries)
                    {
                        if (kv.Value.IsUndefined) continue;
                        if (!first) sb.Append(',');
                        first = false;
                        Quote(sb, kv.Key);
                        sb.Append(':');
                        Append(sb, kv.Value);
                    }
                    sb.Append('}');
                    break;
            }
        }

        private static void Quote(StringBuilder sb, string s)
        {
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    default:
                        if (c < ' ') sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
        }
    }
}
