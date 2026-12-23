import {
  Autocomplete,
  Box,
  Dialog,
  DialogContent,
  IconButton,
  Stack,
  TextField,
  Typography,
  type AutocompleteProps,
} from "@mui/material";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
} from "react";
import { useNavigate } from "react-router";
import { dialogClose } from "./dialog";
import {
  MIN_SEARCH,
  onlyMatch,
  searchGroups,
  searchKinds,
  searchQuery,
  type SearchRow,
} from "./searchKinds";
import { CloseIcon, SearchIcon } from "./icons";
import { FRESH_START } from "./trail";
import { MIN_SERIAL_SEARCH } from "../equipment/equipment";

const NAME = "어디서든 검색";
const PLACEHOLDER = "번호·시리얼·제품·프로젝트·거래처 검색";
const SEARCH_DELAY_MS = 250;
/** 스캐너는 글자를 이보다 촘촘히 보내고, 사람은 이렇게 계속 치지 못한다. */
const SCAN_GAP_MS = 80;

/**
 * 위 막대의 어디서든 검색. 번호·시리얼·이름을 치면 목록마다 조금씩 찾아 보이고, 고르면 그 상세로 간다. 좁으면 아이콘이 되고,
 * 누르면 같은 칸이 대화상자로 열린다. Ctrl+K(⌘K)로도 연다.
 */
export function GlobalSearch({ wide }: { wide: boolean }) {
  return wide ? <SearchBox /> : <SearchButton />;
}

/** Ctrl+K·⌘K. 대화상자나 메뉴가 떠 있으면(그 뒤의 화면은 aria-hidden이다) 아무것도 하지 않는다. */
function useSearchKey(target: RefObject<HTMLElement | null>, run: (target: HTMLElement) => void) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // 한글 자판에서는 key가 "ㅏ"로 올 수 있어 자판의 자리로도 본다.
    const isK = event.code === "KeyK" || event.key.toLowerCase() === "k";
    if (!isK || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (!target.current || target.current.closest('[aria-hidden="true"]')) return;
    event.preventDefault();
    run(target.current);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}

function SearchBox() {
  const input = useRef<HTMLInputElement>(null);
  useSearchKey(input, (el) => {
    el.focus();
    (el as HTMLInputElement).select();
  });
  return (
    <SearchField
      inputRef={input}
      hint
      sx={{
        flex: "0 1 440px",
        // 표 위에서 상자가 하나 더 보이지 않게 밑줄만 둔다. 초점은 밑줄이 굵어져 보인다.
        "& .MuiOutlinedInput-root": { bgcolor: "transparent" },
        "& .MuiInputBase-root .MuiOutlinedInput-notchedOutline": {
          borderWidth: "0 0 1px",
          borderRadius: 0,
        },
        "& .MuiInputBase-root.Mui-focused .MuiOutlinedInput-notchedOutline": {
          borderWidth: "0 0 2px",
        },
      }}
    />
  );
}

function SearchButton() {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useSearchKey(button, () => setOpen(true));
  return (
    <>
      <IconButton ref={button} color="inherit" aria-label={NAME} onClick={() => setOpen(true)}>
        <SearchIcon />
      </IconButton>
      <Dialog
        open={open}
        onClose={dialogClose(() => setOpen(false))}
        fullWidth
        maxWidth="sm"
        slotProps={{
          paper: { "aria-label": NAME, sx: { m: 1, width: "calc(100% - 16px)" } },
          // 화면 자판이 아래를 가리므로 위에 붙인다.
          container: { sx: { alignItems: "flex-start" } },
        }}
      >
        <DialogContent sx={{ p: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <SearchField autoFocus onOpened={() => setOpen(false)} sx={{ flexGrow: 1 }} />
            <IconButton aria-label="닫기" onClick={() => setOpen(false)}>
              <CloseIcon />
            </IconButton>
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** 일부 목록을 못 읽었을 때의 한 줄. 찾은 것 위에 보이고, 읽어 주는 자리(status)라 화면 읽기 프로그램에도 들린다. */
const FailedLine = createContext("");
function SearchStatus({ children, className }: ComponentProps<"div">) {
  const failed = useContext(FailedLine);
  return (
    <div className={className} role="status" aria-live="polite" aria-atomic>
      {children}
      {failed && (
        <Typography variant="body2" color="warning.main" sx={{ px: 2, py: 1 }}>
          {failed}
        </Typography>
      )}
    </div>
  );
}

function SearchField({
  inputRef,
  hint = false,
  autoFocus,
  onOpened,
  sx,
}: {
  inputRef?: RefObject<HTMLInputElement | null>;
  /** 빈 칸에 단축키를 보인다. */
  hint?: boolean;
  autoFocus?: boolean;
  /** 결과를 열어 떠날 때. */
  onOpened?: () => void;
  sx?: AutocompleteProps<SearchRow, false, false, false>["sx"];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [input, setInput] = useState("");
  const [asked, setAsked] = useState("");
  const [open, setOpen] = useState(false);
  // 기다리는 Enter의 번호. 글자를 고치거나 닫거나 떠나면 바꿔, 늦게 온 앞 글자의 결과가 열리지 않게 한다.
  const waiting = useRef(0);
  // 마지막으로 고친 때와, 칸의 글자가 모두 스캐너처럼 들어왔는지.
  const typed = useRef({ at: 0, scanned: false });
  const text = input.trim();

  useEffect(() => {
    const timer = setTimeout(() => setAsked(text), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(
    () => () => {
      waiting.current += 1;
    },
    [],
  );

  const kinds = searchKinds(asked);
  const lists = useQueries({ queries: kinds.map((kind) => searchQuery(kind, asked)) });
  // 온 것부터 보이면 줄이 밀려 다른 것을 누르게 된다. 다 온 뒤에 한 번에 보인다.
  const settled = asked === text && lists.every((l) => !l.isPending && !l.isFetching);
  const groups = settled
    ? searchGroups(
        kinds,
        asked,
        lists.map((l) => (l.isError ? undefined : l.data)),
      )
    : [];
  const options = groups.flatMap((g) => (g.more ? [...g.rows, g.more] : g.rows));
  const failed = settled ? kinds.filter((_, i) => lists[i]?.isError).map((k) => k.label) : [];
  const allFailed = failed.length > 0 && failed.length === kinds.length;

  function change(next: string) {
    waiting.current += 1;
    setInput(next);
  }

  function go(row: SearchRow) {
    change("");
    setAsked("");
    setOpen(false);
    onOpened?.();
    // 넣던 값이 있으면 떠날지 먼저 묻는다(LeaveGuardProvider). 남겠다고 하면 그 화면 그대로다.
    void navigate(row.to, { state: FRESH_START });
  }

  /** 결과가 오기 전에 Enter를 눌렀다(스캐너는 글자 바로 뒤에 보낸다). 이 글자의 결과가 다 오면 하나로 정해질 때만 연다. */
  async function openWhenSettled() {
    const turn = ++waiting.current;
    setAsked(text);
    const asking = searchKinds(text);
    const found = await Promise.allSettled(
      asking.map((kind) => queryClient.fetchQuery(searchQuery(kind, text))),
    );
    if (waiting.current !== turn) return;
    const row = onlyMatch(
      searchGroups(
        asking,
        text,
        found.map((f) => (f.status === "fulfilled" ? f.value : undefined)),
      ),
    );
    if (row) go(row);
  }

  return (
    <FailedLine
      value={
        failed.length > 0 && !allFailed ? `${failed.join("·")} 목록은 검색하지 못했습니다` : ""
      }
    >
      <Autocomplete<SearchRow>
        value={null}
        onChange={(_, row) => row && go(row)}
        inputValue={input}
        onInputChange={(event, next, reason) => {
          if (reason !== "input" && reason !== "clear") return;
          const { at, scanned } = typed.current;
          const now = event?.timeStamp ?? 0;
          const quick = now - at < SCAN_GAP_MS;
          typed.current = {
            at: now,
            scanned: next.length <= 1 || (scanned && quick),
          };
          change(next);
        }}
        open={open && text.length >= MIN_SEARCH}
        onOpen={() => setOpen(true)}
        onClose={() => {
          waiting.current += 1;
          setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          const composing = event.nativeEvent.isComposing;
          const nothingRead = settled && options.length === 0 && failed.length > 0;
          // 열리지 않아도 다음 스캔이 앞 글자 뒤에 붙지 않고 대신하게 한다. 사람은 이어서 쳐 좁힐 수 있게 둔다.
          if (!composing && typed.current.scanned) (event.target as HTMLInputElement).select();
          // 같은 것을 다시 스캔하면 결과가 이미 있다. 보고 누른 Enter가 아니라서 맨 앞 것을 열지 않는다.
          const seen = event.timeStamp - typed.current.at >= SEARCH_DELAY_MS;
          if (!composing && open && settled && seen && !nothingRead) return;
          // 열 결과가 아직 없다. MUI가 처리하지 않게 하고, 한글을 조합하는 Enter는 글자를 끝내는 것일 뿐이다.
          event.defaultMuiPrevented = true;
          if (composing || text.length < MIN_SEARCH) return;
          event.preventDefault();
          setOpen(true);
          if (!settled || !seen || nothingRead) void openWhenSettled();
        }}
        options={options}
        // 찾기는 서버가 한다.
        filterOptions={(rows) => rows}
        groupBy={(row) => row.kind}
        getOptionLabel={(row) => row.title}
        getOptionKey={(row) => row.key}
        isOptionEqualToValue={(a, b) => a.key === b.key}
        autoHighlight
        clearOnBlur={false}
        clearOnEscape
        forcePopupIcon={false}
        loading={!settled}
        loadingText="찾는 중…"
        noOptionsText={
          allFailed
            ? "검색하지 못했습니다. Enter를 누르면 다시 찾습니다"
            : asked.length < MIN_SERIAL_SEARCH
              ? `맞는 것이 없습니다(시리얼은 ${MIN_SERIAL_SEARCH}자부터 찾습니다)`
              : "맞는 것이 없습니다"
        }
        slots={{ status: SearchStatus }}
        slotProps={{
          listbox: {
            "aria-labelledby": undefined,
            "aria-label": "검색 결과",
            sx: { maxHeight: "min(70vh, 640px)" },
          },
        }}
        renderOption={({ key, ...props }, row) => (
          <li key={key} {...props}>
            {row.note === undefined ? (
              <Typography variant="body2" component="div" color="primary">
                {row.title}
              </Typography>
            ) : (
              <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <Typography variant="body2" component="div" sx={{ fontWeight: 600 }}>
                  {row.title}
                </Typography>
                <Typography variant="caption" component="div" color="text.secondary">
                  {row.note}
                </Typography>
              </Box>
            )}
          </li>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            inputRef={inputRef}
            autoFocus={autoFocus}
            placeholder={PLACEHOLDER}
            hiddenLabel
            slotProps={{
              ...params.slotProps,
              input: {
                ...params.slotProps.input,
                startAdornment: <SearchIcon fontSize="small" color="action" sx={{ ml: 0.5 }} />,
                endAdornment: hint && !input && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    aria-hidden
                    sx={{ flexShrink: 0, px: 0.5 }}
                  >
                    Ctrl+K
                  </Typography>
                ),
              },
              htmlInput: {
                ...params.slotProps.htmlInput,
                "aria-label": NAME,
                "aria-keyshortcuts": "Control+K Meta+K",
                enterKeyHint: "search",
              },
            }}
            sx={{
              // 안내 글자의 기본 흐림은 흰 바탕에서 대비가 모자란다.
              "& input::placeholder": { color: "text.secondary", opacity: 1 },
            }}
          />
        )}
        sx={sx}
      />
    </FailedLine>
  );
}
