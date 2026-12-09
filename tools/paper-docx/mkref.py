import sys
from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml.ns import qn
d=Document('ref-default.docx')
S=d.styles
def font(st,size=None,bold=None,italic=None,color=(0,0,0)):
    f=st.font; f.name='Times New Roman'
    rpr=st.element.get_or_add_rPr(); rf=rpr.find(qn('w:rFonts'))
    if rf is None: rf=rpr.makeelement(qn('w:rFonts'),{}); rpr.append(rf)
    for a in ['w:ascii','w:hAnsi','w:cs','w:eastAsia']: rf.set(qn(a),'Times New Roman')
    for a in ['w:asciiTheme','w:hAnsiTheme','w:cstheme','w:eastAsiaTheme']:
        if rf.get(qn(a)) is not None: del rf.attrib[qn(a)]
    if size: f.size=Pt(size)
    if bold is not None: f.bold=bold
    if italic is not None: f.italic=italic
    if color: f.color.rgb=RGBColor(*color)
def para(st,align=None,before=None,after=None,line=None,keep=None,first=None,left=None):
    p=st.paragraph_format
    if align is not None: p.alignment=align
    if before is not None: p.space_before=Pt(before)
    if after is not None: p.space_after=Pt(after)
    if line is not None: p.line_spacing=line
    if keep is not None: p.keep_with_next=keep
    if first is not None: p.first_line_indent=first
    if left is not None: p.left_indent=left
def get(name,base='Normal'):
    try: return S[name]
    except KeyError:
        st=S.add_style(name,WD_STYLE_TYPE.PARAGRAPH); st.base_style=S[base]; return st
J,C,Lf=WD_ALIGN_PARAGRAPH.JUSTIFY,WD_ALIGN_PARAGRAPH.CENTER,WD_ALIGN_PARAGRAPH.LEFT
font(S['Normal'],12); para(S['Normal'],after=8,line=1.15)
for n in ['Body Text','First Paragraph']: st=get(n); font(st,12); para(st,J,0,8,1.15)
st=get('Compact'); font(st,12); para(st,None,0,2,1.0)
st=get('Title'); font(st,16,True); para(st,C,0,6,1.0)
st=get('Author'); font(st,12); para(st,C,0,2,1.0)
st=get('Affiliation'); font(st,12); para(st,C,0,2,1.0)
st=get('Abstract Text'); font(st,11.5); para(st,J,0,8,1.0)
for n,sz,b,a in [('Heading 1',14,12,4),('Heading 2',12,10,4),('Heading 3',12,8,4)]:
    st=[x for x in S if x.name==n][0]; font(st,sz,True,False); para(st,Lf,b,a,1.0,True)
for n in ['Image Caption','Table Caption']:
    st=get(n); font(st,10.5,False,True); para(st,C,4,10,1.0)
S['Table Caption'].paragraph_format.keep_with_next=True; S['Table Caption'].paragraph_format.space_before=Pt(8); S['Table Caption'].paragraph_format.space_after=Pt(6)
for n in ['Captioned Figure','Figure']:
    st=get(n); para(st,C,6,0,1.0,True)
st=get('Reference'); font(st,11); para(st,Lf,0,6,1.0,None,Inches(-0.4),Inches(0.4))
try:
    h=S['Hyperlink']; h.font.color.rgb=RGBColor(0x05,0x63,0xC1); h.font.underline=True
except KeyError: pass
sec=d.sections[0]
sec.page_width=Inches(8.5); sec.page_height=Inches(11)
for m in ['left_margin','right_margin','top_margin','bottom_margin']: setattr(sec,m,Inches(1))
d.save('reference.docx')
