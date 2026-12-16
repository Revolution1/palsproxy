import { applyRenameRules, type RenameJob } from "./rename-rules";
// User patterns can backtrack. The dialog terminates this worker on timeout or edit.
self.onmessage = ({ data }: MessageEvent<RenameJob>) => {
  try {
    self.postMessage(applyRenameRules(data));
  } catch {
    self.postMessage("invalidRegex");
  }
};
