from pathlib import Path
import re,statistics
rows=[]
for f in sorted((Path(__file__).resolve().parents[1]/'site/daily').glob('2026*.html')):
 if not '2026-11-16'<=f.stem<='2026-12-17':continue
 s=f.read_text().replace(',','')
 o,h,l,c=map(int,re.findall(r'<td>\$(\d+)</td>',s)[:4])
 a,b,d,e=map(int,re.findall(r'\$(\d+)',s.split('어제 아침 BTC Agent')[1])[:4])
 assert d<=a<b<=e and l<=c<=h
 rows.append((f.stem,a<=c<=b,d<=c<=e,max(a-c,c-b,0),a<=l and h<=b,d<=l and h<=e,abs(o-c),abs((a+b)/2-c),100*(b-a)/o))
assert len(rows)==32
for r in rows:print(*r)
for group in [rows,rows[:16],rows[16:]]:
 print('n',len(group),[sum(x) for x in list(zip(*group))[1:]],'avg widths',statistics.mean(r[-1] for r in group))
print('worst',max(rows,key=lambda r:r[3]))
