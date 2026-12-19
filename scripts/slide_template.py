"""Development only. Rebuild the embedded slide master using python-pptx 1.0.2."""
from pptx import Presentation
from pptx.util import Inches,Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
import base64,io,zipfile,pathlib
p=Presentation()
p.slide_width=Inches(13.333)
s=p.slides.add_slide(p.slide_layouts[6])
rule=s.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(.8),Inches(1.63),Inches(1.2),Inches(.06))
rule.fill.solid()
rule.fill.fore_color.rgb=RGBColor(62,106,225)
rule.line.fill.background()
for word,y,size,height in [('AE_TITLE',.53,34,.9),('AE_BODY',2.05,20,4.7),('AE_NUM',6.95,12,.35)]:
 t=s.shapes.add_textbox(Inches(.75), Inches(y), Inches(11.8), Inches(height)).text_frame
 t.word_wrap=True
 para=t.paragraphs[0]
 r=para.add_run()
 r.text=word
 r.font.size=Pt(size)
 r.font.name='Microsoft YaHei'
 r.font.bold=size==34
 r.font.color.rgb=RGBColor(31,35,40) if size!=12 else RGBColor(62,106,225)
b=io.BytesIO()
p.save(b)
pathlib.Path('src-tauri/slide.b64').write_text(base64.b64encode(b.getvalue()).decode(),encoding="ascii")

