import { koKR } from "@mui/material/locale";
import { createTheme } from "@mui/material/styles";

/**
 * 테마 기본값 (docs/screens/components.md 1절). 지금은 구조만 정한다: 한국어 문구·시스템 글꼴·작은
 * 밀도·표 숫자 자릿수. 색·글자 크기 단계·움직임은 3단계 기능이 모인 뒤 여기서 한 번에 정한다.
 */
export const theme = createTheme(
  {
    typography: {
      fontFamily: [
        "system-ui",
        "-apple-system",
        '"Segoe UI"',
        '"Malgun Gothic"',
        '"Apple SD Gothic Neo"',
        '"Noto Sans KR"',
        "sans-serif",
      ].join(","),
      button: { textTransform: "none" },
    },
    components: {
      MuiButton: { defaultProps: { size: "small", disableElevation: true } },
      MuiIconButton: { defaultProps: { size: "small" } },
      MuiTextField: { defaultProps: { size: "small" } },
      MuiFormControl: { defaultProps: { size: "small" } },
      MuiAutocomplete: { defaultProps: { size: "small" } },
      MuiTable: { defaultProps: { size: "small" } },
      MuiTableCell: {
        styleOverrides: {
          root: { fontVariantNumeric: "tabular-nums" },
          head: { whiteSpace: "nowrap", fontWeight: 600 },
        },
      },
      MuiChip: { defaultProps: { size: "small" } },
      // 간격을 margin 대신 gap으로 둔다. margin이면 가로로 접힌 둘째 줄 첫 항목이 들여 써진다.
      MuiStack: { defaultProps: { useFlexGap: true } },
    },
  },
  koKR,
);
