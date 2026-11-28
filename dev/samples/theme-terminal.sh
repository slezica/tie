#!/bin/bash
# Theme fixture (tie-dev themeshot): the 16 ANSI colors as foreground and background, bold colors
# (xterm draws them bright), text styles, a line to select; then an interactive bash (prompt, cursor).
names=(black red green yellow blue magenta cyan white)
row() { # label, first SGR code, extra SGR prefix
  printf '%-8s' "$1"
  for i in 0 1 2 3 4 5 6 7; do printf '\e[%s%sm %-7s\e[0m' "$3" "$(($2 + i))" "${names[i]}"; done
  echo
}
row fg 30
row bright 90
row bold 30 '1;'
row bg 40
row bright 100
printf '%-8s' styles
printf '\e[1mbold\e[0m \e[2mdim\e[0m \e[3mitalic\e[0m \e[4munderline\e[0m \e[7minverse\e[0m \e[9mstrike\e[0m \e[2;3mdim italic\e[0m\n'
printf '%-8s%s\n' default 'plain text in the default foreground, on the default background'
printf '%-8s%s\n' select 'the quick brown fox jumps over the lazy dog'
exec /bin/bash --noprofile --norc -i
