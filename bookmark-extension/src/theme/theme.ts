import { createTheme } from '@mui/material/styles';
import { esES } from '@mui/material/locale';

const ink = '#192236';
const muted = '#606c82';
const line = '#e1e5ed';
const accent = '#5946d9';

const theme = createTheme({
  palette: {
    primary: { main: accent, dark: '#4532bd', light: '#eceaff' },
    secondary: { main: '#137868' },
    background: { default: '#f7f8fc', paper: '#ffffff' },
    text: { primary: ink, secondary: muted },
    divider: line,
    action: { hover: '#f2f4fa', selected: '#eeecff' },
    error: { main: '#c33950' },
    success: { main: '#10755d' },
    warning: { main: '#a3550b' },
  },
  typography: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
    h4: { fontSize: 'clamp(1.5rem, 2.25vw, 2rem)', fontWeight: 740, letterSpacing: '-0.04em' },
    h6: { fontSize: '1.075rem', fontWeight: 680, letterSpacing: '-0.02em' },
    body2: { fontSize: '0.875rem', lineHeight: 1.55 },
    button: { textTransform: 'none', letterSpacing: 0, fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ':root': { '--accent': accent, '--ink': ink, '--muted': muted, '--line': line },
        'button, input, select': { font: 'inherit' },
        'a, button': { WebkitTapHighlightColor: 'transparent' },
        ':focus-visible': { outline: '3px solid #9b93f5', outlineOffset: 2 },
        '::selection': { backgroundColor: '#dedbff', color: ink },
      },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiCard: {
      styleOverrides: {
        root: { borderRadius: 16, border: '1px solid ' + line, boxShadow: '0 2px 3px #1a245006' },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 10, whiteSpace: 'normal' },
        contained: { padding: '9px 17px' },
        outlined: { borderColor: line, background: '#fff' },
      },
    },
    MuiIconButton: { styleOverrides: { root: { color: muted, borderRadius: 9 } } },
    MuiChip: { styleOverrides: { root: { borderRadius: 8, fontWeight: 550 } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { borderRadius: 10, backgroundColor: '#fff', fontSize: 14 },
        notchedOutline: { borderColor: line },
      },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 18 } } },
    MuiDialogTitle: { styleOverrides: { root: { fontSize: 19, fontWeight: 680 } } },
    MuiDialogActions: { styleOverrides: { root: { padding: '12px 22px 20px' } } },
    MuiMenu: {
      styleOverrides: { paper: { borderRadius: 12, border: '1px solid ' + line,
        boxShadow: '0 10px 36px #2027471c, 0 2px 4px #20274708' } },
    },
    MuiMenuItem: {
      styleOverrides: { root: { margin: '0 6px', padding: '9px 12px', borderRadius: 7, fontSize: 14 } },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 12, alignItems: 'center' } } },
    MuiTooltip: { styleOverrides: { tooltip: { fontSize: 12, backgroundColor: ink } } },
  },
}, esES);

export default theme;
