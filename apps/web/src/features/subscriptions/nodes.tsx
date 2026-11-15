import { useState } from "react";
import { useDemo } from "../../demo/context";
import { demoNodes, type Profile } from "../../demo/store";
import { Input } from "../../components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "../../components/ui/table";
import { Badge, Empty } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
export function Nodes({ profile }: { profile: Profile }) {
  const { data } = useDemo();
  const [view, setView] = useState(
    profile.releasedRevision ? "published" : "candidates",
  );
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const nodes =
    view === "published"
      ? (profile.releasedNodes ?? [])
      : demoNodes(data.sources.filter((s) => profile.sources.includes(s.id)));
  const matches = nodes.filter((n) =>
    (n.name + n.protocol + n.sourceName + n.region)
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const rows = matches.slice(page * 8, page * 8 + 8);
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>订阅节点</h2>
          <p>当前配置为已保存的节点摘要；分发时可能因 IP 限制剔除来源。</p>
        </div>
        <Badge>{matches.length} 个节点</Badge>
      </div>
      <div className="toolbar">
        <Tabs
          value={view}
          onValueChange={(v) => {
            setView(v);
            setPage(0);
          }}
        >
          <TabsList>
            <TabsTrigger value="published">当前配置</TabsTrigger>
            <TabsTrigger value="candidates">来源全部节点</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          className="max-w-64"
          aria-label="搜索节点"
          placeholder="搜索名称、地区、协议或来源"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
        />
      </div>
      {rows.length ? (
        <>
          <Table className="responsive-table">
            <TableHeader>
              <TableRow>
                <TableHead>节点</TableHead>
                <TableHead>协议</TableHead>
                <TableHead>地区标签</TableHead>
                <TableHead>来源</TableHead>
                <TableHead>连通性</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((n) => (
                <TableRow key={n.id}>
                  <TableCell data-label="节点" className="font-medium">
                    {n.name}
                  </TableCell>
                  <TableCell data-label="协议">
                    <Badge>{n.protocol}</Badge>
                  </TableCell>
                  <TableCell data-label="地区标签">{n.region}</TableCell>
                  <TableCell data-label="来源">{n.sourceName}</TableCell>
                  <TableCell data-label="连通性">未检测</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="form-actions">
            <Button
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </Button>
            <span className="p-2">
              {page + 1} / {Math.max(1, Math.ceil(matches.length / 8))}
            </span>
            <Button
              variant="outline"
              disabled={(page + 1) * 8 >= matches.length}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </Button>
          </div>
        </>
      ) : (
        <Empty
          title={
            view === "published" && !profile.releasedRevision
              ? "尚无生成结果"
              : "没有匹配的节点"
          }
        />
      )}
      <p className="hint">
        清单是虚构示例，不含凭证或真实地址；地区来自示例标签，不是出口实测。
      </p>
    </section>
  );
}
