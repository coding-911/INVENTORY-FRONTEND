import { editFormScreens } from "../../test-editForm";

editFormScreens([
  {
    name: "S-31 프로젝트 상세",
    path: "/projects/project-1",
    api: "/project/project-1",
    value: {
      id: "project-1",
      projectCode: "P-1",
      projectName: "서울",
      status: "ACTIVE",
      customer: { id: "partner-1", partnerName: "버티브" },
      documents: [],
    },
    field: /^메모/,
    key: "note",
    other: { projectName: "다른 사람" },
    save: "저장",
    saved: "서울 프로젝트를 저장했습니다",
    remove: /삭제$/,
    confirmRemove: "삭제",
  },
]);
