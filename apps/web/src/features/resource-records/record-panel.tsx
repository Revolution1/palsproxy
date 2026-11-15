import { useId, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { SelectField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import {
  currencies,
  parseRecord,
  recordDraft,
  recordSummary,
  type ResourceRecord,
} from "./model";

export function RecordSummary({ value }: { value?: ResourceRecord }) {
  const summary = recordSummary(value);
  return (
    <div className="resource-record-summary">
      <span>
        月度成本 <strong>{summary.cost}</strong>
      </span>
      <span>
        每月流量 <strong>{summary.traffic}</strong>
      </span>
    </div>
  );
}
export function RecordPanel({
  value,
  onSave,
  caption,
}: {
  value?: ResourceRecord;
  onSave?: (record: ResourceRecord | undefined) => void;
  caption?: string;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="resource-record-panel">
      <div className="row between wrap">
        <h3>
          成本与流量记录
          <HelpTip label="成本与流量记录">
            手动备注月度成本与流量额度，不收费、不限速、不控制节点分发。额度不是实际用量；留空表示未记录，0
            表示明确记录为零。
          </HelpTip>
        </h3>
        {onSave && !editing && (
          <Button
            size="sm"
            variant="outline"
            type="button"
            onClick={() => setEditing(true)}
          >
            {value ? "编辑记录" : "添加记录"}
          </Button>
        )}
      </div>
      <p className="hint">
        {caption ?? "仅供查看，不参与计费或限制；实际用量以服务商账单为准。"}
      </p>
      {editing && onSave ? (
        <RecordForm
          value={value}
          onCancel={() => setEditing(false)}
          onSave={(record) => {
            onSave(record);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <RecordSummary value={value} />
          {value?.trafficNote && (
            <p className="resource-record-note">
              流量备注：{value.trafficNote}
            </p>
          )}
        </>
      )}
    </section>
  );
}
function RecordForm({
  value,
  onSave,
  onCancel,
}: {
  value?: ResourceRecord;
  onSave: (value: ResourceRecord | undefined) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(() => recordDraft(value));
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      const record = parseRecord(draft);
      onSave(record);
    } catch (e) {
      setError(e instanceof Error ? e.message : "请检查输入。");
    }
  }
  return (
    <form onSubmit={submit} className="resource-record-form">
      <div className="resource-record-fields">
        <div>
          <Label htmlFor={id + "-cost"}>月度成本</Label>
          <Input
            id={id + "-cost"}
            type="number"
            min="0"
            max="1000000000"
            step="0.01"
            placeholder="可选，例如 39"
            value={draft.monthlyCost}
            onChange={(e) =>
              setDraft({ ...draft, monthlyCost: e.target.value })
            }
          />
        </div>
        <div>
          <Label>币种</Label>
          <SelectField
            aria-label="成本币种"
            value={draft.currency}
            onChange={(e) => setDraft({ ...draft, currency: e.target.value })}
          >
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
        </div>
        <div>
          <Label htmlFor={id + "-traffic"}>每月流量额度（GB）</Label>
          <Input
            id={id + "-traffic"}
            type="number"
            min="0"
            max="1000000000"
            step="0.01"
            placeholder="可选，例如 150"
            value={draft.monthlyTrafficGb}
            onChange={(e) =>
              setDraft({ ...draft, monthlyTrafficGb: e.target.value })
            }
          />
        </div>
      </div>
      <Label htmlFor={id + "-note"}>流量备注（可选）</Label>
      <Textarea
        id={id + "-note"}
        maxLength={160}
        placeholder="例如：仅计算出站流量，每月 15 日重置；不限量也可在此备注。"
        value={draft.trafficNote}
        onChange={(e) => setDraft({ ...draft, trafficNote: e.target.value })}
      />
      <p className="hint">
        GB 按十进制记录，1 TB = 1,000 GB。全部留空并保存可清除记录；0
        不表示不限量。
      </p>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <div className="form-actions">
        <Button type="button" variant="outline" onClick={onCancel}>
          取消
        </Button>
        <Button type="submit">保存记录</Button>
      </div>
    </form>
  );
}
