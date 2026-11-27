import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Popconfirm, Spin, message } from "antd";
import { DeleteOutlined, UndoOutlined } from "@ant-design/icons";
import { formatFileSize } from "@file-manage/shared";
import { useTRPC } from "@/services/trpc";
import { errorMessage } from "@/utils";
import { DeletedFileGlyph } from "@/components/ui";
import "@/styles/file-ui.css";

export function TrashPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [messageApi, contextHolder] = message.useMessage();

  const { data, isFetching } = useQuery(trpc.file.trash.queryOptions());
  const list = data ?? [];

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: trpc.file.pathKey() });
  };

  const restoreMutation = useMutation(
    trpc.file.restore.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("已恢复");
      },
      onError: (error) => messageApi.error(errorMessage(error, "恢复失败")),
    })
  );

  const purgeMutation = useMutation(
    trpc.file.purge.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("已彻底删除");
      },
      onError: (error) => messageApi.error(errorMessage(error, "删除失败")),
    })
  );

  return (
    <div className="file-page">
      {contextHolder}
      <div className="file-head">
        <div>
          <h1>回收站</h1>
          <p>已删除的文件 · 共 {list.length} 项</p>
        </div>
      </div>

      <Spin spinning={isFetching}>
        {list.length === 0 ? (
          <div className="file-canvas">
            <div className="file-empty">
              <span className="file-empty-icon">
                <DeletedFileGlyph size={56} />
              </span>
              <span>回收站是空的</span>
            </div>
          </div>
        ) : (
          <div className="file-canvas" style={{ padding: 0 }}>
            <div className="file-list">
              {list.map((item) => (
                <div key={item.id} className="file-row">
                  <span className="file-row-icon">
                    <DeletedFileGlyph size={30} />
                  </span>
                  <span className="file-name">{item.name}</span>
                  <span className="file-size">
                    {item.kind === "folder" ? "-" : formatFileSize(item.size)}
                  </span>
                  <span className="file-actions">
                    <Button
                      type="text"
                      size="small"
                      icon={<UndoOutlined />}
                      onClick={() => restoreMutation.mutate({ id: item.id })}
                    >
                      恢复
                    </Button>
                    <Popconfirm
                      title="彻底删除后不可恢复"
                      okText="删除"
                      cancelText="取消"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => purgeMutation.mutate({ id: item.id })}
                    >
                      <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                        彻底删除
                      </Button>
                    </Popconfirm>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Spin>
    </div>
  );
}
