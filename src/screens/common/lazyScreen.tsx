import { lazy, Suspense, useState, type ComponentType } from "react";
import { ScreenLoading } from "./QueryState";

/** 화면 파일을 받지 못했다. 새 버전을 배포해 옛 파일이 없어졌거나 인터넷이 끊겼다. */
export class ScreenLoadError extends Error {}

const loaders: (() => Promise<unknown>)[] = [];

/**
 * 열 때 파일을 받는 화면(router.tsx). 받는 동안 화면 틀(메뉴)은 두고 본문에 불러오는 중을 보인다. 받지 못하면
 * ScreenLoadError로 `ScreenError`가 새로고침을 안내한다. 화면마다 다른 컴포넌트라, 다른 화면으로 가면 앞 화면을 붙들지 않고
 * 바로 바뀐다. 두 주소가 한 화면을 이어 쓰면(S-90) 라우트에 같은 컴포넌트를 준다. 따로 만들면 주소가 바뀔 때 새로 그려진다.
 */
export function lazyScreen<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
): ComponentType {
  let loaded: ComponentType | undefined;
  const loadScreen = async () => (loaded ??= (await load())[name]);
  loaders.push(loadScreen);
  const Lazy = lazy<ComponentType>(async () => {
    try {
      return { default: await loadScreen() };
    } catch (cause) {
      throw new ScreenLoadError("화면 파일을 받지 못했습니다", { cause });
    }
  });
  return function LazyScreen() {
    // 이미 받은 화면은 바로 그린다. lazy는 받아 둔 파일이라도 처음에는 뼈대를 잠깐(0.3초쯤) 보인다. 연 뒤에는 바꾸지 않는다.
    const [Screen] = useState(() => loaded ?? Lazy);
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Screen />
      </Suspense>
    );
  };
}

/**
 * 나머지 화면 파일을 하나씩 미리 받는다(main.tsx가 첫 화면을 그린 뒤 부른다). 화면을 옮길 때 기다리지 않고, 앱을 열어 둔 채
 * 새 버전이 배포돼도 받아 둔 화면은 그대로 열린다. 못 받으면 그만둔다. 그 화면을 열 때 다시 받는다.
 */
export async function preloadScreens() {
  try {
    for (const load of loaders) await load();
  } catch {
    // 여는 화면이 알린다.
  }
}
