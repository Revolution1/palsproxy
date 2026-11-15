import { useParams } from "react-router-dom";
import { Link } from "react-router-dom";
import { useDemo } from "../demo/context";
import { Empty } from "../components/ui/common";
import MachineList from "../features/infrastructure/machine-list";
import MachineDetail from "../features/infrastructure/machine-detail";
import NodeDetail from "../features/infrastructure/node-detail";
export default function InfrastructurePage() {
  const { id, nodeId } = useParams();
  const { data } = useDemo();
  if (!id) return <MachineList />;
  const machine = data.infrastructure.machines.find((m) => m.id === id);
  if (!machine)
    return (
      <Empty title="没有找到这台服务器">
        <Link to="/machines">返回自建服务器</Link>
      </Empty>
    );
  if (nodeId) {
    const node = data.infrastructure.nodes.find(
      (n) => n.id === nodeId && n.machineId === id,
    );
    return node ? (
      <NodeDetail key={node.id} node={node} machine={machine} />
    ) : (
      <Empty title="没有找到这个节点">
        <Link to={"/machines/" + id}>返回服务器</Link>
      </Empty>
    );
  }
  return <MachineDetail key={machine.id} machine={machine} />;
}
