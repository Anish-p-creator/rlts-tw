import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
plt.rcParams.update({'font.family':'serif','font.serif':['Liberation Serif','Times New Roman','DejaVu Serif'],'font.size':10,
  'axes.edgecolor':'#c2c2c2','axes.linewidth':0.8,'xtick.color':'#444','ytick.color':'#444','axes.labelcolor':'#222'})
BLUE,ORANGE,AQUA='#257de0','#f47230','#00b894'
import os; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'figs')+'/'

# Fig: recall vs false pages per hour (zero FA plotted at 0.1)
pts=[('Sentinel (full)',0.42,96.4,'S'),('Sentinel w/o integrity & canary',0.42,78.2,'A'),('Sentinel w/o clinical gate',24.26,100,'A'),
     ('Sentinel w/o anticipation',0.42,87.3,'A'),
     ('B1 liveness (v3 backend)',0.1,9.1,'B'),('B2 static rules (v3 dashboard)',0.1,22.7,'B'),('B2+ rules + SLO',0.1,57.6,'B'),('B3 Gaussian 3σ',61.1,100,'B')]
style={'S':(BLUE,'o',90),'A':(AQUA,'D',55),'B':(ORANGE,'s',55)}
fig,ax=plt.subplots(figsize=(6.5,3.6),dpi=220)
ax.set_xscale('log'); ax.set_xlim(0.06,400); ax.set_ylim(0,110)
ax.grid(True,which='major',color='#e7e7e7',lw=0.7); ax.set_axisbelow(True)
for s in ['top','right']: ax.spines[s].set_visible(False)
off={'Sentinel (full)':(8,-3),'Sentinel w/o integrity & canary':(8,-3),'Sentinel w/o clinical gate':(-10,4),'Sentinel w/o anticipation':(8,-3),
     'B1 liveness (v3 backend)':(8,-3),'B2 static rules (v3 dashboard)':(8,-3),'B2+ rules + SLO':(8,-3),'B3 Gaussian 3σ':(8,-3)}
for n,x,y,g in pts:
    c,m,sz=style[g]; ax.scatter([x],[y],s=sz,c=c,marker=m,edgecolors='white',linewidths=1.2,zorder=3)
    dx,dy=off[n]; ax.annotate(n,(x,y),xytext=(dx,dy),textcoords='offset points',fontsize=8.5,color='#222',ha='left' if dx>0 else 'right')
ax.set_xlabel('False pages per hour (log scale; zero plotted at 0.1)'); ax.set_ylabel('Fault recall (%)')
from matplotlib.lines import Line2D
h=[Line2D([],[],marker=style[k][1],ls='',color=style[k][0],markersize=7,label=l) for k,l in [('S','Sentinel'),('A','Sentinel ablation'),('B','Baseline')]]
ax.legend(handles=h,loc='lower right',frameon=False,fontsize=8.5)
ax.axvspan(0.06,1,color='#257de0',alpha=0.05,lw=0); ax.text(0.07,104,'sustainable paging (< 1 per hour)',fontsize=8,color='#555')
fig.tight_layout(); fig.savefig(OUT+'tradeoff.png'); plt.close(fig)

# Fig: RCA accuracy by ranking method
meth=['Sentinel TA-PPR','Plain PPR','Score ranking','B3 Gaussian 3σ']
t1=[94.7,84.3,65.4,52.4]; t3=[100,99.7,78.3,54.2]
import numpy as np
x=np.arange(len(meth)); w=0.36
fig,ax=plt.subplots(figsize=(6.5,3.0),dpi=220)
b1=ax.bar(x-w/2-0.01,t1,w,color=BLUE,label='Top-1'); b2=ax.bar(x+w/2+0.01,t3,w,color=ORANGE,label='Top-3')
for b in list(b1)+list(b2): ax.text(b.get_x()+b.get_width()/2,b.get_height()+1.5,f'{b.get_height():.1f}',ha='center',fontsize=8,color='#222')
ax.set_xticks(x); ax.set_xticklabels(meth); ax.set_ylim(0,112); ax.set_ylabel('Root-cause accuracy (%)')
ax.grid(True,axis='y',color='#e7e7e7',lw=0.7); ax.set_axisbelow(True)
for s in ['top','right']: ax.spines[s].set_visible(False)
ax.legend(frameon=False,ncol=2,loc='upper right',fontsize=8.5)
fig.tight_layout(); fig.savefig(OUT+'rca.png'); plt.close(fig)

# Fig: detection delay per fault (P-full vs B3) - mean delay seconds
faults=['nginx-misconfig','mosquitto-acl','engine-stall','mysql-deadlock','gateway-silent','clickhouse-oom','disk-pressure','cpu-saturation','rf-interference','tomcat-memleak']
pf=[2.2,2.5,4.4,6.8,9.8,18.5,20.3,34.5,34.7,100.0]
b2p=[59.0,59.0,None,64.1,None,118.8,149.0,135.3,None,None]
y=np.arange(len(faults)); h=0.38
fig,ax=plt.subplots(figsize=(6.5,3.6),dpi=220)
ax.barh(y-h/2-0.01,pf,h,color=BLUE,label='Sentinel')
bv=[v if v is not None else 0 for v in b2p]
ax.barh(y+h/2+0.01,bv,h,color=ORANGE,label='B2+ rules + SLO')
for i,v in enumerate(pf): ax.text(v+2,i-h/2,f'{v:.1f}',va='center',fontsize=7.5,color='#222')
for i,v in enumerate(b2p): ax.text((v or 0)+2,i+h/2,f'{v:.1f}' if v else 'missed',va='center',fontsize=7.5,color='#222')
ax.set_yticks(y); ax.set_yticklabels(faults,fontsize=8.5); ax.invert_yaxis(); ax.set_xlim(0,175)
ax.set_xlabel('Mean detection delay (s); lower is better')
ax.grid(True,axis='x',color='#e7e7e7',lw=0.7); ax.set_axisbelow(True)
for s in ['top','right']: ax.spines[s].set_visible(False)
ax.legend(frameon=False,loc='lower right',fontsize=8.5)
fig.tight_layout(); fig.savefig(OUT+'delay.png'); plt.close(fig)
