import { doc, PARTNER, PROJECT, PURCHASE } from "../../test-fixtures";
import {
  conflictReloadFails,
  offlineBack,
  opensFresh,
  projectReadLate,
  rereadFails,
  rereadKeeps,
  startServer,
} from "../../test-reread";

// 프로젝트·거래 문서 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

const DRAFT = { ...PURCHASE, status: "DRAFT" };
const EDIT = "/trade-documents/document-1/edit";

startServer();

rereadFails([{ name: "S-33 거래 문서 수정", path: EDIT, answers: doc(DRAFT), field: "메모" }]);

rereadKeeps([
  {
    name: "S-33 거래 문서 수정: 다른 사람이 취소했다",
    path: EDIT,
    answers: doc(DRAFT),
    field: "메모",
    later: doc({ ...PURCHASE, status: "CANCELLED", version: 2 }),
    notice: /취소된 문서는 고칠 수 없습니다/,
  },
]);

projectReadLate([
  {
    name: "S-33 거래 문서 만들기",
    path: "/trade-documents/new?projectId=project-1",
    field: "메모",
  },
]);

conflictReloadFails([
  {
    name: "S-31 프로젝트 상세",
    path: "/projects/project-1",
    api: "/project/project-1",
    value: { ...PROJECT, customer: PARTNER, documents: [], version: 1 },
    field: "메모",
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
  {
    name: "S-33 거래 문서 수정",
    path: EDIT,
    api: "/project/trade-document/document-1",
    value: DRAFT,
    field: "메모",
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
]);

opensFresh([
  {
    name: "S-33 거래 문서 수정",
    path: EDIT,
    old: doc({ ...DRAFT, note: "옛 메모" }),
    before: /옛 메모/,
    later: doc({ ...DRAFT, note: "새 메모", version: 2 }),
    after: /새 메모/,
  },
]);

offlineBack([
  {
    name: "S-33 거래 문서 수정",
    path: "/trade-documents/document-2/edit",
    of: (id) => ({
      [`/project/trade-document/document-${id}`]: { ...DRAFT, id: `document-${id}` },
    }),
    field: /^메모/,
  },
]);
