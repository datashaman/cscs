import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import {
  addEvidence,
  getChangeSetById,
  loadChangeSets,
  EVIDENCE_OUTCOMES,
  EVIDENCE_TYPES,
  type ChangeSetRecord,
  type EvidenceOutcome,
  type EvidenceRecord,
  type EvidenceType,
} from "../store.js";

export interface AttachEvidenceOptions {
  repoPath: string;
  id: string;
  checkpointId: string;
  type: string;
  label: string;
  outcome: string;
  method: string;
  output?: string;
}

export interface AttachEvidenceResult {
  ok: boolean;
  repoPath: string;
  id: string;
  checkpointId: string;
  evidence?: EvidenceRecord;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

function isEvidenceType(value: string): value is EvidenceType {
  return (EVIDENCE_TYPES as readonly string[]).includes(value);
}

function isEvidenceOutcome(value: string): value is EvidenceOutcome {
  return (EVIDENCE_OUTCOMES as readonly string[]).includes(value);
}

export async function attachEvidence(
  options: AttachEvidenceOptions,
): Promise<AttachEvidenceResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);
  const id = options.id?.trim() ?? "";
  const checkpointId = options.checkpointId?.trim() ?? "";

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return { ok: false, repoPath, id, checkpointId, errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  if (!id) {
    errors.push("A change-set id is required.");
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  if (!checkpointId) {
    errors.push("A checkpoint id is required.");
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const type = options.type?.trim() ?? "";
  if (!isEvidenceType(type)) {
    errors.push(
      `Evidence type must be one of: ${EVIDENCE_TYPES.join(", ")}. Received: "${type}".`,
    );
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const label = options.label?.trim() ?? "";
  if (!label) {
    errors.push("An evidence label is required.");
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const outcome = options.outcome?.trim() ?? "";
  if (!isEvidenceOutcome(outcome)) {
    errors.push(
      `Evidence outcome must be one of: ${EVIDENCE_OUTCOMES.join(", ")}. Received: "${outcome}".`,
    );
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const method = options.method?.trim() ?? "";
  if (!method) {
    errors.push("An evidence method/command is required.");
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const output = options.output ?? "";

  const changeSet = await getChangeSetById(repoPath, id);
  if (!changeSet) {
    const known = (await loadChangeSets(repoPath)).map((c) => c.id);
    errors.push(
      `No change set found with id ${id}.` +
        (known.length > 0
          ? ` Known change-set ids: ${known.join(", ")}`
          : " No change sets exist yet."),
    );
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const checkpoint = changeSet.checkpoints.find((c) => c.id === checkpointId);
  if (!checkpoint) {
    const known = changeSet.checkpoints.map((c) => c.id);
    errors.push(
      `No checkpoint found with id ${checkpointId} on change set ${id}.` +
        (known.length > 0
          ? ` Known checkpoint ids: ${known.join(", ")}`
          : " No checkpoints exist yet."),
    );
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const evidence: EvidenceRecord = {
    id: randomUUID(),
    checkpointId,
    type,
    label,
    outcome,
    method,
    output,
    createdAt: new Date().toISOString(),
  };

  const updatedChangeSet = await addEvidence(repoPath, id, evidence);

  return {
    ok: true,
    repoPath,
    id,
    checkpointId,
    evidence,
    changeSet: updatedChangeSet,
    errors,
  };
}
