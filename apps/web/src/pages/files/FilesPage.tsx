import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Breadcrumb, Button, Dropdown, Input, Modal, Space, Spin, Upload, message } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  FolderAddOutlined,
  FolderOutlined,
  FileOutlined,
  MoreOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { formatFileSize } from "@file-manage/shared";
import { useTRPC } from "@/services/trpc";
import { errorMessage, fileToBase64 } from "@/utils";
import "@/styles/file-ui.css";

export function FilesPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [messageApi, contextHolder] = message.useMessage();

  const path = searchParams.get("path") ?? "";
  const setPath = (next: string) => {
    if (next) setSearchParams({ path: next });
    else setSearchParams({});
  };

  const { data, isFetching } = useQuery(trpc.file.list.queryOptions({ path }));
  const list = data ?? [];

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: trpc.file.pathKey() });
  };

  const uploadMutation = useMutation(
    trpc.file.uploadBase64.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("上传成功");
      },
      onError: (error) => messageApi.error(errorMessage(error, "上传失败")),
    })
  );

  const createFolderMutation = useMutation(
    trpc.file.createFolder.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("目录已创建");
      },
      onError: (error) => messageApi.error(errorMessage(error, "创建失败")),
    })
  );

  const renameMutation = useMutation(
    trpc.file.rename.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("已重命名");
      },
      onError: (error) => messageApi.error(errorMessage(error, "重命名失败")),
    })
  );

  const trashMutation = useMutation(
    trpc.file.trashOne.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("已移入回收站");
      },
      onError: (error) => messageApi.error(errorMessage(error, "操作失败")),
    })
  );

  const onUpload = async (file: File) => {
    const base64 = await fileToBase64(file);
    uploadMutation.mutate({ path, filename: file.name, contentType: file.type, base64 });
  };

  const onCreateFolder = () => {
    let name = "";
    Modal.confirm({
      title: "新建目录",
      content: (
        <Input
          placeholder="目录名"
          onChange={(event) => {
            name = event.target.value;
          }}
        />
      ),
      onOk: () => {
        if (!name.trim()) {
          messageApi.warning("请输入目录名");
          return Promise.reject(new Error("目录名不能为空"));
        }
        createFolderMutation.mutate({ path, name: name.trim() });
      },
    });
  };

  const onRename = (id: string, currentName: string) => {
    let name = currentName;
    Modal.confirm({
      title: "重命名",
      content: (
        <Input
          defaultValue={currentName}
          onChange={(event) => {
            name = event.target.value;
          }}
        />
      ),
      onOk: () => renameMutation.mutate({ id, name: name.trim() }),
    });
  };

  const crumbs = useMemo(() => {
    const segments = path ? path.split("/") : [];
    const items = [{ title: "全部文件", path: "" }];
    let acc = "";
    for (const segment of segments) {
      acc = acc ? `${acc}/${segment}` : segment;
      items.push({ title: segment, path: acc });
    }
    return items;
  }, [path]);

  return (
    <div className="file-page">
      {contextHolder}
      <div className="file-head">
        <h1>文件</h1>
        <p>管理你的文件与目录 · 共 {list.length} 项</p>
      </div>

      <div className="file-toolbar">
        <Breadcrumb
          items={crumbs.map((item) => ({
            title: <a onClick={() => setPath(item.path)}>{item.title}</a>,
          }))}
        />
        <Space>
          <Button icon={<FolderAddOutlined />} onClick={onCreateFolder}>
            新建目录
          </Button>
          <Upload
            showUploadList={false}
            beforeUpload={(file) => {
              void onUpload(file);
              return false;
            }}
          >
            <Button icon={<UploadOutlined />} loading={uploadMutation.isPending}>
              上传文件
            </Button>
          </Upload>
        </Space>
      </div>

      <Spin spinning={isFetching}>
        {list.length === 0 ? (
          <div className="file-empty">这个目录还没有文件</div>
        ) : (
          <div className="file-list">
            {list.map((item) => (
              <div key={item.id} className="file-row">
                <span className="file-icon">
                  {item.kind === "folder" ? <FolderOutlined /> : <FileOutlined />}
                </span>
                <span
                  className="file-name"
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (item.kind === "folder") setPath(item.path);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    if (item.kind === "folder") setPath(item.path);
                  }}
                >
                  {item.name}
                </span>
                <span className="file-size">
                  {item.kind === "folder" ? "-" : formatFileSize(item.size)}
                </span>
                <Dropdown
                  trigger={["click"]}
                  menu={{
                    items: [
                      { key: "rename", label: "重命名", icon: <EditOutlined /> },
                      {
                        key: "trash",
                        label: "移入回收站",
                        icon: <DeleteOutlined />,
                        danger: true,
                      },
                    ],
                    onClick: ({ key, domEvent }) => {
                      domEvent.stopPropagation();
                      if (key === "rename") onRename(item.id, item.name);
                      else trashMutation.mutate({ id: item.id });
                    },
                  }}
                >
                  <Button type="text" icon={<MoreOutlined />} />
                </Dropdown>
              </div>
            ))}
          </div>
        )}
      </Spin>
    </div>
  );
}
