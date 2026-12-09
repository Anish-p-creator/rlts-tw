import sys, copy
from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
src,dst=sys.argv[1],sys.argv[2]
d=Document(src)
TW=9360
def el(tag,**attrs):
    e=OxmlElement(tag)
    for k,v in attrs.items(): e.set(qn(k),str(v))
    return e
for t in d.tables:
    tbl=t._tbl; tp=tbl.tblPr
    for tag in ['w:tblW','w:tblLayout','w:tblBorders','w:jc','w:tblStyle','w:tblLook','w:tblCellMar']:
        for x in tp.findall(qn(tag)): tp.remove(x)
    b=el('w:tblBorders')
    for side in ['top','left','bottom','right','insideH','insideV']:
        b.append(el('w:'+side,**{'w:val':'single','w:sz':4,'w:space':0,'w:color':'A6A6A6'}))
    m=el('w:tblCellMar')
    for side,v in [('top',40),('left',80),('bottom',40),('right',80)]: m.append(el('w:'+side,**{'w:w':v,'w:type':'dxa'}))
    newEls=[el('w:tblW',**{'w:w':TW,'w:type':'dxa'}),el('w:jc',**{'w:val':'center'}),b,el('w:tblLayout',**{'w:type':'fixed'}),m]
    tail=[x for x in tp if x.tag in (qn('w:tblCaption'),qn('w:tblDescription'))]
    for x in tail: tp.remove(x)
    for x in newEls+tail: tp.append(x)
    grid=tbl.tblGrid; cols=grid.findall(qn('w:gridCol'))
    ws=[float(c.get(qn('w:w')) or 1) for c in cols]; tot=sum(ws)
    new=[int(round(TW*w/tot)) for w in ws]; new[-1]+=TW-sum(new)
    for c,w in zip(cols,new): c.set(qn('w:w'),str(w))
    for ri,row in enumerate(t.rows):
        trPr=row._tr.get_or_add_trPr()
        if ri==0:
            trPr.append(el('w:tblHeader'))
        trPr.append(el('w:cantSplit'))
        for ci,cell in enumerate(row.cells):
            tcPr=cell._tc.get_or_add_tcPr()
            for x in tcPr.findall(qn('w:tcW')): tcPr.remove(x)
            tcPr.insert(0,el('w:tcW',**{'w:w':new[ci] if ci<len(new) else 1000,'w:type':'dxa'}))
            if ri==0:
                tcPr.append(el('w:shd',**{'w:val':'clear','w:color':'auto','w:fill':'D9E2F3'}))
            tcPr.append(el('w:vAlign',**{'w:val':'center'}))
            for p in cell.paragraphs:
                pf=p.paragraph_format; pf.space_before=Pt(1); pf.space_after=Pt(1); pf.line_spacing=1.0
                for r in p.runs:
                    r.font.size=Pt(9); r.font.name='Times New Roman'
                    if ri==0: r.font.bold=True; r.font.color.rgb=RGBColor(0x1F,0x38,0x64)
# footer with centred page number
sec=d.sections[0]
pm=sec._sectPr.find(qn('w:pgMar'))
for a,v in [('w:header','720'),('w:footer','720'),('w:gutter','0')]:
    if pm.get(qn(a)) is None: pm.set(qn(a),v)
fp=sec.footer.paragraphs[0] if sec.footer.paragraphs else sec.footer.add_paragraph()
fp.alignment=WD_ALIGN_PARAGRAPH.CENTER
r=fp.add_run(); r.font.size=Pt(10); r.font.name='Times New Roman'
r._r.append(el('w:fldChar',**{'w:fldCharType':'begin'}))
it=OxmlElement('w:instrText'); it.set(qn('xml:space'),'preserve'); it.text=' PAGE '; r._r.append(it)
r._r.append(el('w:fldChar',**{'w:fldCharType':'separate'}))
t2=OxmlElement('w:t'); t2.text='1'; r._r.append(t2)
r._r.append(el('w:fldChar',**{'w:fldCharType':'end'}))
# keywords paragraph justified; equations paragraphs centred spacing
for p in d.paragraphs:
    if p.text.startswith('Keywords:'):
        p.alignment=WD_ALIGN_PARAGRAPH.JUSTIFY
d.save(dst)
# --- equation numbering: turn each display equation into centred inline math + right-aligned number
d=Document(dst)
M='{http://schemas.openxmlformats.org/officeDocument/2006/math}'
num=0
for p in d.paragraphs:
    P=p._p
    paras=[c for c in P if c.tag==M+'oMathPara']
    if len(paras)!=1: continue
    num+=1
    mp=paras[0]; om=[c for c in mp if c.tag==M+'oMath'][0]
    idx=list(P).index(mp); P.remove(mp)
    def tabrun():
        r=OxmlElement('w:r'); r.append(OxmlElement('w:tab')); return r
    P.insert(idx,tabrun()); P.insert(idx+1,om); P.insert(idx+2,tabrun())
    r=OxmlElement('w:r'); t=OxmlElement('w:t'); t.text=f'({num})'; r.append(t); P.insert(idx+3,r)
    pPr=P.get_or_add_pPr(); tabs=OxmlElement('w:tabs')
    for val,pos in [('center',4680),('right',9360)]:
        tb=OxmlElement('w:tab'); tb.set(qn('w:val'),val); tb.set(qn('w:pos'),str(pos)); tabs.append(tb)
    ps=pPr.find(qn('w:pStyle'))
    if ps is not None: ps.addnext(tabs)
    else: pPr.insert(0,tabs)
    jc=pPr.find(qn('w:jc'))
    if jc is not None: pPr.remove(jc)
    p.paragraph_format.space_before=Pt(4); p.paragraph_format.space_after=Pt(8)
print('equations numbered:',num)
d.save(dst)
