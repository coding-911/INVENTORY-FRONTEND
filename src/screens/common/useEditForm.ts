import { useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useForm, type FieldValues, type Resolver } from "react-hook-form";

/**
 * "최신 내용 다시 보기": 서버에서 새로 읽은 내용만 준다. 못 읽었으면 앞서 읽어 둔 것을 주지 않고 undefined를 준다. 부르는 쪽은
 * 그때 넣던 값과 오류를 그대로 두어 다시 누를 수 있게 한다(못 읽었다는 알림은 QueryState가 보인다).
 *
 * 인터넷이 끊겨 있어도 바로 보내 실패하게 한다(networkMode "always"). 기본값은 조회를 멈춰 두고 성공한 것처럼 끝낸다.
 */
export async function readLatest<T>(queryClient: QueryClient, queryKey: QueryKey) {
  const query = queryClient.getQueryCache().find<T>({ queryKey });
  if (!query) return undefined;
  const { options } = query;
  try {
    return await query.fetch(
      { ...options, networkMode: "always", retry: false },
      { cancelRefetch: true },
    );
  } catch {
    return undefined;
  } finally {
    query.setOptions(options);
  }
}

/**
 * 상세 화면에 늘 열려 있는 수정 폼. 폼을 채운 때의 내용을 붙잡는다: 저장은 original과 비교하고 그때의 version을 보낸다.
 * 넣던 값이 있는 동안 다른 사람이 고친 내용을 다시 읽어 오면 그대로 두어, 저장할 때 버전 충돌로 알게 한다. 사용 중지처럼
 * 폼의 칸이 그대로인 변경은 따라간다. 다른 대상을 열면 부르는 쪽이 key로 폼을 새로 만든다.
 *
 * 저장한 뒤 서버가 준 내용으로 칸을 채우므로, 부르는 쪽은 저장을 보내는 동안 폼을 막아(inert, useKeepFocus) 이어서 넣은
 * 값이 지워지지 않게 한다. 저장 뒤 다시 읽기는 기다리지 않는다(그동안 넣는 값은 남는다).
 */
export function useEditForm<F extends FieldValues, T extends { version?: number }>({
  latest,
  toForm,
  resolver,
  queryKey,
}: {
  latest: T;
  /** 화면 바깥에 둔 함수로 준다. */
  toForm: (value: T) => F;
  resolver: (original: F) => Resolver<F>;
  /** latest를 읽는 조회. */
  queryKey: QueryKey;
}) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState(latest);
  const original = useMemo(() => toForm(base), [toForm, base]);
  const form = useForm<F>({ resolver: resolver(original), values: original });
  const { isDirty } = form.formState;
  if (
    latest !== base &&
    latest.version! >= base.version! &&
    (!isDirty || JSON.stringify(toForm(latest)) === JSON.stringify(original))
  ) {
    setBase(latest);
  }

  function refill(value: T | undefined) {
    if (!value) return;
    // 서버가 다듬어(앞뒤 공백 등) original과 같아진 값도 칸에 다시 채운다. values는 내용이 바뀔 때만 채운다.
    form.reset(toForm(value));
    setBase(value);
    // 제목과 사용 중지·삭제 창도 다시 읽기를 기다리지 않고 이 내용과 version을 쓴다.
    queryClient.setQueryData(queryKey, value);
  }

  return {
    form,
    original,
    version: base.version!,
    /** 저장한 뒤 서버가 준 내용으로 채운다. */
    refill,
    /** 넣던 값을 버리고 새로 읽은 내용으로 채운다. 못 읽었으면 그대로 두고 false. */
    reload: async () => {
      const fresh = await readLatest<T>(queryClient, queryKey);
      refill(fresh);
      return fresh !== undefined;
    },
  };
}

/** 저장을 보내는 동안 막은(inert) 폼은 포커스를 잃는다. 풀리면 있던 칸에 돌려놓아 이어서 넣을 수 있게 한다. */
export function useKeepFocus(saving: boolean) {
  const focused = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (saving) focused.current = document.activeElement as HTMLElement | null;
    // 그사이 다른 곳(삭제 창 등)으로 옮긴 포커스는 가져오지 않는다.
    else if (document.activeElement === document.body) focused.current?.focus();
  }, [saving]);
}
