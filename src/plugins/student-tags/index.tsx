import { lazy } from "react"
import { TagsOutlined } from "@ant-design/icons"
import { definePlugin } from "../../core"

const TagEditorDialog = lazy(() =>
  import("../../components/TagEditorDialog").then((m) => ({ default: m.TagEditorDialog }))
)

export const studentTagsPlugin = definePlugin({
  meta: {
    id: "plugin-student-tags",
    name: "学生标签分组",
    nameKey: "plugins.items.studentTags.name",
    version: "1.0.0",
    description: "为学生建立多维标签分类与兴趣/职能分组，支持批量归类与标签筛选视图。",
    descriptionKey: "plugins.items.studentTags.description",
    category: "tagging",
    icon: <TagsOutlined />,
    defaultEnabled: true,
  },
  slots: {
    "student:tag-dialog": TagEditorDialog,
  },
})
