import { koKR } from "@mui/material/locale";
import { alpha, createTheme } from "@mui/material/styles";

/** 손가락으로 누르는 기기 중 폭이 sm(600px) 이상인 것(태블릿). 그보다 좁으면 MUI 기본이 이미 48px이다. */
const COARSE_SM_UP = "@media (pointer: coarse) and (min-width: 600px)";

/**
 * 색의 역할 (docs/screens/components.md 1절). 바탕은 짙은 초록·흰 종이·산호 분홍 셋이고, 분홍은 화면에서 하나만 가리킬 때
 * 쓴다(지금 메뉴, 불러오는 중 막대). 상태색(DOT)은 상태 글자 앞의 점에만 쓴다.
 */
export const COLOR = {
  green: "#17382f",
  paper: "#fefdfb",
  pink: "#f3a097",
  link: "#1d5a49",
  muted: "#5b6a63",
  /** 입력 칸·보조 단추의 테두리 */
  edge: "#87948d",
  /** 표의 줄 사이 선 */
  line: "#e4e7e0",
  /** 펼친 줄의 제목 줄 */
  open: "#e4eae5",
  /** 함께 열린 줄, 지금 처리할 줄 */
  openSub: "#f9fbf8",
  /** 펼친 묶음이 끝나는 선 */
  openEnd: "#c3cdc6",
  hover: "#f3f5ef",
  /** 짙은 초록 위의 흐린 글자(왼쪽 메뉴) */
  onGreen: "#b4c4bc",
} as const;

/** 상태 글자 앞 점의 다섯 가지 색. neutral은 빈 동그라미로 그린다. */
export const DOT = {
  positive: COLOR.link,
  active: "#76ad93",
  warning: "#d3a441",
  negative: "#a8352a",
  neutral: COLOR.edge,
} as const;

/** 로고와 홈의 큰 숫자에만 쓰는 글꼴(굵기 500). 본문에는 쓰지 않는다. */
export const DISPLAY_FONT = '"Imbue Variable", "Noto Sans KR Variable", serif';

/** 손가락으로 누르는 기기에서 글 속 링크를 44px로 누르게 한다. 보이는 자리는 그대로다. 링크를 품은 상자의 sx에 준다. */
export const TOUCH_LINKS = {
  "@media (pointer: coarse)": {
    "& a:not(.MuiButtonBase-root)": {
      display: "inline-block",
      paddingBlock: "13px",
      marginBlock: "-13px",
    },
  },
} as const;

const FOCUS = `2px solid ${COLOR.green}`;

/**
 * 테마 (docs/screens/components.md 1절): 색·글꼴·글자 크기·간격과 MUI 부품의 모양을 여기 한 곳에서 정한다. 화면에서는
 * 색 값을 직접 쓰지 않는다.
 */
export const theme = createTheme(
  {
    palette: {
      primary: { main: COLOR.green, light: COLOR.link, dark: "#0f2821", contrastText: COLOR.paper },
      secondary: { main: COLOR.pink, contrastText: COLOR.green },
      success: { main: COLOR.link, contrastText: COLOR.paper },
      info: { main: "#46695b", contrastText: COLOR.paper },
      warning: { main: "#7c5a10", contrastText: COLOR.paper },
      error: { main: DOT.negative, contrastText: COLOR.paper },
      text: { primary: COLOR.green, secondary: COLOR.muted },
      background: { default: COLOR.paper, paper: COLOR.paper },
      divider: COLOR.line,
      action: { hover: COLOR.hover },
    },
    shape: { borderRadius: 2 },
    typography: {
      fontFamily: [
        '"Noto Sans KR Variable"',
        '"Noto Sans KR"',
        '"Apple SD Gothic Neo"',
        '"Malgun Gothic"',
        "sans-serif",
      ].join(","),
      h5: { fontSize: "1.5625rem", fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.3 },
      h6: { fontSize: "1.0625rem", fontWeight: 700, letterSpacing: "-0.01em", lineHeight: 1.5 },
      subtitle1: { fontSize: "0.9375rem", fontWeight: 700 },
      subtitle2: { fontSize: "0.875rem", fontWeight: 700 },
      body1: { fontSize: "0.875rem", letterSpacing: 0 },
      body2: { fontSize: "0.84375rem", letterSpacing: 0 },
      caption: { fontSize: "0.78125rem", letterSpacing: 0 },
      button: { textTransform: "none", letterSpacing: 0 },
    },
    components: {
      // 키보드로 옮긴 초점이 어디 있는지 보이게 한다. MUI 기본은 옅은 바탕색뿐이라 표의 링크·채운 버튼에서 안 보인다.
      MuiButtonBase: {
        styleOverrides: {
          root: {
            touchAction: "manipulation",
            "&.Mui-focusVisible": { outline: FOCUS, outlineOffset: 1 },
          },
        },
      },
      MuiLink: {
        defaultProps: { color: "primary.light" },
        styleOverrides: {
          root: {
            textUnderlineOffset: 3,
            textDecorationColor: alpha(COLOR.link, 0.35),
            "&:hover": { textDecorationColor: "currentColor" },
            "&:focus-visible": { outline: FOCUS, outlineOffset: 2 },
          },
        },
      },
      MuiCircularProgress: { defaultProps: { "aria-label": "불러오는 중" } },
      MuiLinearProgress: {
        styleOverrides: {
          root: { backgroundColor: "transparent" },
          bar: { backgroundColor: COLOR.pink },
        },
      },
      // 키보드로 올라간 줄·칸이 고정된 위 막대(48px)와 표 머리에 가리지 않게 한다.
      // 손가락으로 누르는 기기(태블릿·폰)에서만 누르는 곳을 44px 이상으로 키운다. PC 밀도는 그대로다.
      MuiCssBaseline: {
        styleOverrides: {
          html: { scrollPaddingTop: 96 },
          body: { wordBreak: "keep-all", overflowWrap: "break-word" },
          // 라우터의 Link를 그대로 쓴 링크도 MUI 링크와 같은 모양으로 둔다. 단추·메뉴로 쓴 링크는 부품 스타일이 이긴다.
          a: {
            color: COLOR.link,
            textUnderlineOffset: 3,
            textDecorationColor: alpha(COLOR.link, 0.35),
          },
          "a:focus-visible": { outline: FOCUS, outlineOffset: 2 },
          "h1, h2": { textWrap: "balance" },
          // 움직임을 줄이라고 한 기기에서는 창·메뉴가 바로 뜬다. 불러오는 중 막대는 상태를 알리는 것이라 그대로 둔다.
          "@media (prefers-reduced-motion: reduce)": {
            "*, *::before, *::after": { transitionDuration: "0.01ms !important" },
            ".MuiSkeleton-root": { animation: "none !important" },
          },
          "@media (pointer: coarse)": {
            ".MuiButtonBase-root, .MuiInputBase-root, .MuiPaginationItem-root": {
              minHeight: 44,
            },
            ".MuiIconButton-root": { minWidth: 44 },
            // 16px보다 작은 칸을 누르면 아이패드가 화면을 확대한다.
            ".MuiInputBase-input": { fontSize: 16 },
          },
        },
      },
      // MUI 9는 color="text.secondary" 같은 점 표기를 타입 오류 없이 무시한다. 화면에서 쓰는 두 가지를 여기서 받는다.
      MuiTypography: {
        variants: [
          { props: { color: "text.secondary" }, style: { color: COLOR.muted } },
          { props: { color: "warning.main" }, style: { color: "#7c5a10" } },
        ],
      },
      MuiAppBar: { defaultProps: { elevation: 0 } },
      // 메뉴·창의 끝까지 스크롤해도 뒤의 화면이 따라 움직이지 않는다.
      MuiDrawer: { styleOverrides: { paper: { overscrollBehavior: "contain" } } },
      MuiDialogContent: { styleOverrides: { root: { overscrollBehavior: "contain" } } },
      MuiButton: {
        defaultProps: { size: "small", disableElevation: true },
        styleOverrides: {
          root: { fontSize: "0.84375rem", fontWeight: 500, lineHeight: 1.5, minWidth: 0 },
          contained: { padding: "5px 18px", fontWeight: 700 },
          outlined: { padding: "4px 14px" },
          text: { padding: "5px 8px" },
        },
        variants: [
          {
            props: { variant: "contained", color: "primary" },
            style: { "&:hover": { backgroundColor: "#24503f" } },
          },
          {
            props: { variant: "outlined", color: "primary" },
            style: { borderColor: COLOR.edge, "&:hover": { borderColor: COLOR.green } },
          },
          { props: { variant: "text", color: "primary" }, style: { color: COLOR.link } },
        ],
      },
      MuiIconButton: { defaultProps: { size: "small" } },
      MuiTextField: { defaultProps: { size: "small" } },
      MuiFormControl: { defaultProps: { size: "small" } },
      // 칸 이름은 테두리에 걸치지 않고 늘 칸 위에 둔다. 비었을 때와 채웠을 때 자리가 같아 폼을 훑기 쉽다.
      MuiInputLabel: {
        defaultProps: { shrink: true },
        styleOverrides: {
          root: {
            position: "static",
            transform: "none",
            maxWidth: "100%",
            marginBottom: 3,
            fontSize: "0.78125rem",
            lineHeight: "18px",
            pointerEvents: "auto",
          },
        },
      },
      // 고르기 묶음(라디오·체크)의 이름. 입력 칸의 이름과 크기·높이를 맞춘다.
      MuiFormLabel: {
        styleOverrides: { root: { fontSize: "0.78125rem", lineHeight: "18px", marginBottom: 3 } },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            backgroundColor: "#fff",
            "&.Mui-disabled": { backgroundColor: "transparent" },
            "&.MuiInputBase-sizeSmall:not(.MuiInputBase-multiline) > .MuiInputBase-input": {
              paddingBlock: 6,
              paddingLeft: 10,
            },
            // 한 줄로 시작하는 메모 칸도 옆의 한 줄 칸과 높이가 같다. 길게 쓰면 아래로 늘어난다.
            "&.MuiInputBase-sizeSmall.MuiInputBase-multiline": {
              padding: "6px 10px",
              "& textarea": { lineHeight: "20px" },
              "@media (pointer: coarse)": { paddingBlock: 12 },
            },
          },
          notchedOutline: { top: 0, borderColor: COLOR.edge, "& legend": { display: "none" } },
        },
      },
      MuiFormHelperText: { styleOverrides: { root: { marginInline: 0, lineHeight: 1.4 } } },
      MuiFormControlLabel: { styleOverrides: { label: { fontSize: "0.84375rem" } } },
      // 고르기 목록 항목·메뉴 항목(선택 칸 목록 포함)은 MUI가 sm 이상에서 높이를 auto로 되돌려 전역 규칙이 닿지 않는다.
      // 그 규칙 뒤에 오도록 부품 스타일에 둔다.
      MuiAutocomplete: {
        defaultProps: { size: "small" },
        styleOverrides: {
          inputRoot: {
            "&.MuiOutlinedInput-root.MuiInputBase-sizeSmall": {
              paddingBlock: 2,
              paddingLeft: 4,
              "& > .MuiAutocomplete-input": { padding: "4px 4px 4px 6px" },
            },
          },
          // 여럿 고르는 칸에서 고른 것(시리얼 등). 손가락으로는 지우기를 44px로 누른다.
          tag: {
            height: 28,
            borderRadius: 2,
            backgroundColor: COLOR.open,
            fontSize: "0.84375rem",
            fontVariantNumeric: "tabular-nums",
            "& .MuiChip-deleteIcon": { color: COLOR.muted, "&:hover": { color: COLOR.green } },
            "@media (pointer: coarse)": {
              height: 44,
              "& .MuiChip-deleteIcon": {
                boxSizing: "border-box",
                width: 44,
                height: 44,
                margin: 0,
                padding: 13,
              },
            },
          },
          listbox: { [COARSE_SM_UP]: { "& .MuiAutocomplete-option": { minHeight: 44 } } },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: { fontSize: "0.875rem", [COARSE_SM_UP]: { minHeight: 44 } },
        },
      },
      MuiPopover: {
        defaultProps: { elevation: 3 },
        styleOverrides: { paper: { border: `1px solid ${COLOR.line}` } },
      },
      MuiMenu: { defaultProps: { elevation: 3 } },
      MuiDialogTitle: { styleOverrides: { root: { fontSize: "1.0625rem", fontWeight: 700 } } },
      MuiDialogActions: { styleOverrides: { root: { padding: "8px 24px 20px" } } },
      MuiTooltip: {
        styleOverrides: {
          tooltip: { backgroundColor: COLOR.green, fontSize: "0.78125rem", fontWeight: 400 },
        },
      },
      MuiAlert: {
        styleOverrides: {
          root: { border: "1px solid", paddingBlock: 2, alignItems: "center" },
          action: { flexShrink: 0, whiteSpace: "nowrap", paddingTop: 0, alignItems: "center" },
        },
        variants: [
          {
            props: { variant: "standard", severity: "error" },
            style: {
              color: DOT.negative,
              backgroundColor: "#f8f0ec",
              borderColor: DOT.negative,
              "& .MuiAlert-icon": { color: DOT.negative },
            },
          },
          {
            props: { variant: "standard", severity: "warning" },
            style: {
              color: COLOR.green,
              backgroundColor: "#fbf6e8",
              borderColor: DOT.warning,
              "& .MuiAlert-icon": { color: "#7c5a10" },
            },
          },
          ...(["info", "success"] as const).map((severity) => ({
            props: { variant: "standard" as const, severity },
            style: {
              color: COLOR.green,
              backgroundColor: COLOR.openSub,
              borderColor: COLOR.openEnd,
              "& .MuiAlert-icon": { color: COLOR.link },
            },
          })),
        ],
      },
      // 탭과 "보기" 고르기는 같은 모양이다: 상자 없이 지금 것만 굵은 글자와 밑줄.
      MuiTabs: {
        styleOverrides: {
          root: { minHeight: 36 },
          list: { gap: 18 },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 36,
            minWidth: 0,
            padding: "6px 0",
            fontSize: "0.875rem",
            fontWeight: 400,
            "&.Mui-selected": { fontWeight: 700 },
            "@media (pointer: coarse)": { minHeight: 44 },
          },
        },
      },
      MuiToggleButtonGroup: { styleOverrides: { root: { gap: 18 } } },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            // 묶음(ToggleButtonGroup)이 이웃 단추의 테두리를 겹치는 규칙보다 세게 둔다.
            "&.MuiToggleButton-root": {
              margin: 0,
              padding: "5px 0",
              border: 0,
              borderBottom: "2px solid transparent",
              borderRadius: 0,
              fontSize: "0.875rem",
              fontWeight: 400,
              lineHeight: 1.5,
              color: COLOR.muted,
              "&:hover": { backgroundColor: "transparent", color: COLOR.green },
              "&.Mui-selected, &.Mui-selected:hover": {
                backgroundColor: "transparent",
                borderColor: COLOR.green,
                color: COLOR.green,
                fontWeight: 700,
              },
            },
          },
        },
      },
      MuiPaginationItem: {
        styleOverrides: {
          root: {
            fontVariantNumeric: "tabular-nums",
            "&.Mui-selected, &.Mui-selected:hover": {
              backgroundColor: COLOR.green,
              color: COLOR.paper,
              fontWeight: 700,
            },
          },
        },
      },
      MuiTable: { defaultProps: { size: "small" } },
      // 숨긴 글자(HiddenText)의 자리를 표 상자 안에 묶는다. 묶지 않으면 좁은 폭에서 화면 전체가 옆으로 밀린다.
      MuiTableContainer: { styleOverrides: { root: { position: "relative" } } },
      MuiTableCell: {
        styleOverrides: {
          root: { fontVariantNumeric: "tabular-nums", borderBottomColor: COLOR.line },
          sizeSmall: {
            padding: "6px 10px",
            // 태블릿 폭에서 열이 많은 표가 되도록 옆으로 밀리지 않게 한다.
            "@media (max-width: 899.95px)": { paddingInline: 6 },
          },
          // 손가락으로는 줄과 줄 안의 링크를 44px로 누른다. 링크는 보이는 자리는 그대로 두고 누르는 자리만 넓힌다.
          body: {
            fontSize: "0.84375rem",
            "@media (pointer: coarse)": {
              height: 44,
              "& a:only-child:not(.MuiButtonBase-root)": {
                display: "inline-block",
                paddingBlock: 13,
                marginBlock: -13,
              },
            },
          },
          head: {
            whiteSpace: "nowrap",
            fontSize: "0.78125rem",
            fontWeight: 500,
            color: COLOR.muted,
            borderBottom: `1.5px solid ${COLOR.green}`,
          },
          stickyHeader: { backgroundColor: COLOR.paper },
        },
      },
      MuiTableSortLabel: {
        styleOverrides: { root: { "&.Mui-active": { color: COLOR.green, fontWeight: 700 } } },
      },
      MuiChip: { defaultProps: { size: "small" } },
      // 간격을 margin 대신 gap으로 둔다. margin이면 가로로 접힌 둘째 줄 첫 항목이 들여 써진다.
      MuiStack: { defaultProps: { useFlexGap: true } },
    },
  },
  koKR,
);
