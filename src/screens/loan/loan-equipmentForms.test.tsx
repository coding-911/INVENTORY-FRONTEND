import { equipmentForms, UPS } from "../../test-equipmentForms";

const loanOf = (direction: "IN" | "OUT", movedQuantity: number) => ({
  id: `loan-${direction}`,
  loanNo: "LN-1",
  direction,
  partner: { id: "pt", partnerName: "버티브" },
  settlementMethod: "IN_KIND",
  status: "OPEN",
  approval: { status: "APPROVED" },
  lines: [{ id: "ll", lineNo: 1, product: UPS, quantity: 5, movedQuantity, settledQuantity: 0 }],
  changes: [],
  settlements: [],
  version: 1,
});

equipmentForms(
  [
    {
      name: "대여 출고",
      path: "/stock/loans/loan-OUT/issue",
      fields: [["출발 위치", "A-01"]],
      equipment: "장비",
      send: "내보내기",
    },
    {
      name: "대차 정산",
      path: "/stock/loans/loan-IN/settle",
      fields: [
        ["동급 모델 (보내는 제품)", "P-2"],
        ["나가는 위치", "A-01"],
      ],
      equipment: "장비",
      send: "승인 요청",
    },
  ],
  { "/loan/loan-OUT": loanOf("OUT", 0), "/loan/loan-IN": loanOf("IN", 5) },
);
