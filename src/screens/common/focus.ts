import type { BaseSyntheticEvent, RefObject } from "react";

/** 위 막대(48px)에 가리지 않게 보이는 자리로 옮긴다. jsdom에는 없는 함수다. */
function reveal(element: Element) {
  element.scrollIntoView?.({ block: "center" });
}

/**
 * root 안에서 처음 잘못된 칸으로 초점을 옮긴다. 화면 밖이면 보이는 자리로 옮긴다. 잘못된 칸이 없으면 false.
 */
export function focusInvalid(root: Element): boolean {
  const field = [
    ...root.querySelectorAll<HTMLElement>(
      'input[aria-invalid="true"], textarea[aria-invalid="true"], [role="combobox"][aria-invalid="true"]',
    ),
  ].find((el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true");
  if (!field) return false;
  field.focus({ preventScroll: true });
  reveal(field);
  return true;
}

/** 검사에 걸린 칸을 그린 뒤 첫 칸으로 간다. react-hook-form을 쓰지 않는 대화상자·표가 쓴다. */
export function focusInvalidSoon(box: RefObject<HTMLElement | null>) {
  setTimeout(() => box.current && focusInvalid(box.current));
}

/**
 * react-hook-form의 handleSubmit 둘째 인자. 화면의 검사에 걸리면 화면에서 가장 위의 잘못된 칸으로 간다(react-hook-form은
 * 고르기 칸을 건너뛰고, 여러 줄 폼에서 화면 순서와 다른 칸으로 갈 수 있다). 칸이 아닌 오류(예: "하나 이상 넣어 주세요")만
 * 있으면 그 알림을 보인다.
 */
export function onInvalid(_errors: unknown, event?: BaseSyntheticEvent) {
  const form = event?.target as Element | undefined;
  if (!(form instanceof Element)) return;
  // react-hook-form이 오류를 그리고 자기 순서로 초점을 옮긴 다음에 한다.
  setTimeout(() =>
    setTimeout(() => {
      if (focusInvalid(form)) return;
      const alert = form.querySelector('[role="alert"]');
      if (alert) reveal(alert);
    }),
  );
}

/**
 * 보낸 요청이 실패했다. 서버가 짚은 칸이 있으면(onField) 그 칸으로, 없으면 오류 알림이 보이게 하고 초점은 누른 버튼에 둔다.
 * 장비 고르기처럼 보내기를 막지 않는 안내도 칸을 잘못됨으로 표시하므로, 서버가 짚지 않았으면 칸을 찾지 않는다.
 */
export function showFailure(alert: Element | null, onField: boolean) {
  if (!alert) return;
  const form = alert.closest('form, [role="dialog"]');
  if (onField && form && focusInvalid(form)) return;
  alert.scrollIntoView?.({ block: "nearest" });
}
