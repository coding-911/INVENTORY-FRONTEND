/**
 * 입력이 있는 대화상자의 onClose (컨벤션 "대화상자"). 바깥을 눌러서는 닫지 않는다. 보내는 중이거나 넣은
 * 내용이 있으면(dirty) Esc로도 닫지 않는다. 닫기 버튼은 onClose를 바로 부르고, 보내는 중에는 막는다. 넣던 값이
 * 실수로 사라지지 않게 한다.
 */
export function dialogClose(
  onClose: () => void,
  { dirty = false, pending = false }: { dirty?: boolean; pending?: boolean } = {},
) {
  return (_event: object, reason: "backdropClick" | "escapeKeyDown") => {
    if (reason === "backdropClick" || pending || dirty) return;
    onClose();
  };
}
