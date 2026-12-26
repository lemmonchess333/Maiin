# marks.py: phones with numbered parts. Coordinates in the phone's own points (393 wide).
from PIL import Image,ImageDraw,ImageFont
import glob
B=[f for f in glob.glob('/usr/share/fonts/**/*.ttf',recursive=True) if f.endswith(('LiberationSans-Bold.ttf','DejaVuSans-Bold.ttf'))][0]
OURS='#5b3fd6';THEIRS='#d9480f'
def rnd(im):
  m=Image.new('L',im.size,0);ImageDraw.Draw(m).rounded_rectangle((0,0,*im.size),52,fill=255);return m
def make(out,phones,W=780,G=70):
  H=int(W*852/393);k=W/393
  c=Image.new('RGB',(len(phones)*(W+G)+G,H+130),'#d9d9e0');d=ImageDraw.Draw(c);L=ImageFont.truetype(B,46);N=ImageFont.truetype(B,38)
  for i,(t,p,col,marks) in enumerate(phones):
    p=Image.open(p).convert('RGB');h=int(W*p.height/p.width);p=p.resize((W,h),Image.LANCZOS);f=Image.new('RGB',(W,H),p.getpixel((W//2,h-1)));f.paste(p,(0,0))
    x=G+i*(W+G);c.paste(f,(x,96),rnd(f));d.text((x+8,24),t,font=L,fill=col)
    for (n,mx,my) in marks:
      q=OURS if n.isdigit() else THEIRS;cx,cy=x+mx*k,96+my*k;r=33
      d.ellipse((cx-r-4,cy-r-4,cx+r+4,cy+r+4),fill='white');d.ellipse((cx-r,cy-r,cx+r,cy+r),fill=q);d.text((cx,cy),n,font=N,fill='white',anchor='mm')
  c.save(out,quality=90);print(out,c.size)
