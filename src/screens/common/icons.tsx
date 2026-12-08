import { SvgIcon, type SvgIconProps } from "@mui/material";

// 아이콘 라이브러리를 넣지 않고 쓰는 몇 개만 그린다(Material 아이콘 모양).

export function MenuIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 18h18v-2H3zm0-5h18v-2H3zm0-7v2h18V6z" />
    </SvgIcon>
  );
}

export function ExpandMoreIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z" />
    </SvgIcon>
  );
}

export function ExpandLessIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m12 8-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z" />
    </SvgIcon>
  );
}
