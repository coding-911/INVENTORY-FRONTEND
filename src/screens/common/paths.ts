/** S-02 비밀번호 변경 주소. 비밀번호 변경이 필요한 사용자를 보내는 곳이다. */
export const PASSWORD_PATH = "/me/password";

/** 세션이 끝나 S-01로 돌아갈 때 보여 줄 안내. 주소가 아니라 화면 이동 상태로 넘긴다. */
export interface LoginNotice {
  notice?: string;
}
