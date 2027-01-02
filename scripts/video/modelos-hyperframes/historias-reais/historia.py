"""Histórias com cenas reais (01/01/2027, pedido do Rodrigo): monta o Reels com clipes filmados do Pexels.

Uso: python historia.py CAMPOS.json SAIDA.mp4 --cenas PASTA [--fps 30] [--teste 1.2,5]
- CAMPOS.json: historia, ramo, formato, cor, elenco ("noite:1,2;dono:3"), botao, temposCenas (começo de cada linha da fala) e legendaPalavras (Whisper).
- PASTA: branch banco-cenas-reels (cenas antigas). As novas vêm do Pexels na hora (public/banco/pessoas/indice.json).
- Cada linha da fala é um momento da história: as cenas e as telas entram na hora em que a linha é falada.
Grava também SAIDA.sons.json (sons.py), SAIDA.musica.wav (tensa antes do Nexus, animada depois) e SAIDA.capa.jpg.
Para criar história nova: acrescente em pt.json > historias (e em campos.historia.opcoes) e em montar().
"""
import argparse,html,json,math,os,pathlib,random,re,subprocess,sys,tempfile,unicodedata,zipfile
AQUI=pathlib.Path(__file__).resolve().parent; ASSETS=AQUI.parent/'nexus-em-movimento'/'assets'; MUS=AQUI.parents[3]/'public'/'reels-musicas'
FPS=30; NQ={}; LUZ={}; TMP=None; UIS=[]
RAMOS={
'geral':dict(trab=['7424078','4253352','3996909','40409469','6565434','29532464'],dona='5404975',cta=['7423916','6276965','8428492'],msg='Oi! Ainda dá para pedir?',resp='Dá sim! O que vai ser?',preco='Oi! Quanto custa?',post=('12','Buquê do dia<br>com entrega'),semana=['01','04','07','11','13','16'],artes='05:Agenda aberta|06:Cores novas|11:Presente pronto',leg='Chegou novidade por aqui! Passe na loja ou chame no direct para reservar o seu.',negocio=('sua.loja','Seu negócio','13'),palavras=['CORTAR','ATENDER','RECEBER','LIMPAR'],corre=['7424086','5780020','29532464','40409469'],avisos=['Oi! Vocês abrem hoje?','Qual o valor?','Tem para entrega?']),
'comida':dict(trab=['4253352','40409469','16423978','29532464'],dona='13736678',cta=['7423916','9046227'],msg='Oi! Ainda dá para pedir?',resp='Dá sim! O que vai ser?',preco='Oi! Quanto é a pizza?',post=('02','Pizza da casa<br>saindo do forno'),semana=['01','04','02','16','03','04'],artes='02:Pizza da casa|03:Açaí montado|01:Burger do dia',leg='Saiu do forno agora! Peça pelo direct e receba quentinho na sua casa.',negocio=('seu.restaurante','Comida caseira','04'),palavras=['COZINHAR','ATENDER','SERVIR','LIMPAR'],corre=['4253352','5780020','29532464','40409469'],avisos=['Oi! Vocês abrem hoje?','Qual o valor?','Tem para entrega?']),
'beleza':dict(trab=['7424078','3996909','3997187','7424077','3996892'],dona='5404975',cta=['6276965','7204499'],msg='Oi! Tem horário amanhã?',resp='Tem sim! Manhã ou tarde?',preco='Oi! Quanto é o corte?',post=('05','Agenda aberta<br>desta semana'),semana=['05','06','11','05','06','11'],artes='05:Agenda aberta|06:Cores novas|11:Cuidado completo',leg='Agenda aberta para esta semana! Escolha o seu horário e venha se cuidar.',negocio=('seu.salao','Salão e beleza','05'),palavras=['CORTAR','ATENDER','RECEBER','LIMPAR'],corre=['7424086','3996909','3996892','3997187'],avisos=['Oi! Tem horário hoje?','Quanto é o corte?','Pode ser à tarde?']),
'loja':dict(trab=['8484954','6565434','8345816','8322524'],dona='13736678',cta=['8322524','6565340'],msg='Oi! Ainda tem o tamanho M?',resp='Tem sim! Quer que eu separe?',preco='Oi! Quanto custa essa blusa?',post=('10','Chegou novidade<br>na loja'),semana=['10','13','11','10','13','11'],artes='10:Nova coleção|13:Óculos de verão|11:Presente pronto',leg='Chegou novidade na loja! Chame no direct e reserve o seu tamanho.',negocio=('sua.loja','Moda e acessórios','10'),palavras=['ARRUMAR','ATENDER','VENDER','EMBALAR'],corre=['8484954','8322524','6565434','8345816'],avisos=['Oi! Vocês abrem hoje?','Tem no tamanho M?','Vocês entregam?'])}
MAIS=[('Alguém aí?','12'),('Ainda tem vaga?','01'),('Qual o endereço?','15'),('Aceita cartão?','04'),('Oi??','09'),('Posso reservar?','06'),('Vocês sumiram','16')]
BANCO={e['id']:e for e in json.loads((AQUI.parents[3]/'public'/'banco'/'pessoas'/'indice.json').read_text())['cenas']}
OBJETOS={'6115073':.42,'38410501':.48,'5075219':.25,'16407861':.2}  # onde começa o assunto nas cenas sem pessoa
# formatos do vídeo: cinema (tela cheia), moldura (cartão em fundo de cor), celular (dentro do telefone), dividida (dois lados)
FORMATOS=('cinema','moldura','celular','dividida')
# destaque em fundo escuro, destaque em fundo claro, fundo escuro, fundo claro
CORES={'azul':('#57B6FF','#1668D8','#0B1830','#E4F0FF'),'laranja':('#FFA64D','#D9560B','#23130A','#FFF0E0'),'verde':('#4BE08C','#0B8A4B','#08201A','#E2F8EA'),'rosa':('#FF7FB2','#CF2A6E','#260D1C','#FFE8F1')}
def elenco(campos,ramo):
    """Quem aparece: a ordem vem do editor (que lembra quem já saiu). Sem ela, sorteia do banco."""
    E={}
    for p in str(campos.get('elenco') or '').split(';'):
        n,_,v=p.partition(':')
        if v: E[n]=[i for i in v.split(',') if i in BANCO]
    def todos(papel):
        L=[e['id'] for e in BANCO.values() if e['papel']==papel and (papel not in('trab','dono') or ramo=='geral' or e.get('ramo')==ramo)]
        if papel=='dono' and ramo!='geral' and len(L)<4: L+=[e['id'] for e in BANCO.values() if e['papel']=='dono' and e.get('ramo')=='geral']
        random.shuffle(L); return L
    filas={}; usados_=set()
    def pegar(papel,letra=False):  # letra: cena com espaço em cima, para a palavra que passa atrás da cabeça
        if papel not in filas: a=E.get(papel,[]); filas[papel]=a+[i for i in todos(papel) if i not in a]
        f=filas[papel]; livre=[i for i in f if i not in usados_] or f; c=next((i for i in livre if not letra or i in E.get(papel,[]) or .14<=BANCO[i].get('cab',.2)<=.55),livre[0]); f.remove(c); f.append(c); usados_.add(c); return c
    return pegar
def montar(hist,ramo,T,E,botao,campos={},palavras=()):
    """Devolve cenas, letras atrás da pessoa e telas, presas ao começo (T) e ao fim (E) de cada linha."""
    if hist=='fome': ramo='comida'
    if hist=='duas': ramo='loja'
    g=RAMOS[ramo]; P=elenco(campos,ramo); c=lambda i:max(0,T[i]-.17); TOT=round(E[-1]+2.1,2); S=[]
    def s(cl_,en,a,b,z0=1.0,z1=1.09,v=1,tom='q'):
        e=BANCO.get(cl_,{}); S.append((cl_,en+e.get('ini',0),round(a,3),round(b,3),z0,z1,v,tom))
    def cortes(a,b,n):
        k=(b-a)/n
        for i in range(n): s(P('trab'),.3,a+i*k,a+(i+1)*k,1.12,1.02,1.25)
    r=dict(g,avisos=[(q,f) for q,f in zip(g['avisos'],('07','10','03'))]+MAIS,tras=[],tot=TOT,quem=('marina.silva','07'))
    if hist=='noite':
        rev=c(6); n=P('noite',True); r['quem']=('rafael.souza','10') if BANCO[n].get('homem') else ('marina.silva','07')
        s('16407861',.5,0,c(1),1,1.12,3.3/max(.8,c(1)),'f'); s('6115073',5.2,c(1),c(2),1.25,1.1,1,'f'); s(n,.3,c(2),c(3),1.02,1.12,1,'f'); s(n,2.2,c(3),c(4),1.3,1.2,1,'f'); s(P('preoc'),.5,c(4),c(5),1.1,1.25,1,'f'); s('5780020',3.6,c(5),rev,1,1.1,1,'f')
        s(P('sorri'),.5,rev,c(7),1.15,1); s('5075219',1,c(7),c(8),1,1.12,1.3); s(P('dono'),.5,c(8),c(10)); cortes(c(10),c(11),4); s(P('dono'),.5,c(11),c(12)); s(P('dono'),0,c(12),TOT,1,1.07)
        r['tras']=[(c(2),c(3),'22:47',n,370,335)]
        r['ui']=[('balao',T[3]-.1,c(5),g['msg']),('espera',T[4]-.03,c(5),''),('carimbo',T[5],rev,'VENDA<br>PERDIDA'),('logo',rev,rev+1.08,''),('chat',rev+.95,c(7)-.05,g['msg']+'|'+g['resp']),('aprova',c(8)+.05,c(10),str(T[9]+.25)),('agenda',c(11)+.08,c(12),''),('cta',c(12)+.05,TOT,botao)]
    elif hist=='parado':
        rev=c(4); n=P('preoc',True); s(n,.3,0,c(1),1,1.1,1,'f'); s('5075219',.5,c(1),c(2),1,1.18,1.3,'f'); s('38410501',2,c(2),c(3),1.1,1.25,1,'f'); s('6115073',3.6,c(3),rev,1.3,1.15,1,'f')
        s(P('trab'),.3,rev,c(5),1.12,1); s(P('trab'),.3,c(5),c(6),1.05,1); s(P('dono'),.5,c(6),c(8)); s(P('trab'),.5,c(8),c(9),1.1,1,1.2); s(P('dono'),.5,c(9),c(10),1,1.06); cortes(c(10),c(11),3); s(P('dono'),0,c(11),TOT,1,1.07)
        r['tras']=[(0,c(1),*(('FECHADO',n,300,182) if n=='5896041' else ('PARADO',n,300,206)))]
        r['ui']=[('perfil',c(2)+.05,c(3)+.5,''),('logo',rev,rev+1.1,''),('artes',rev+.95,c(5),g['artes']),('legenda',c(5)+.05,c(6),g['leg']),('aprova',c(6)+.02,c(8),str(T[7]+.12)),('agenda',c(9)+.06,c(10),''),('cta',c(11)+.05,TOT,botao)]
    elif hist=='correria':
        rev=c(5); n=P('preoc',True)
        for i in range(4): s(P('trab'),.4,0 if i==0 else T[i]-.08,c(4) if i==3 else T[i+1]-.08,1.12,1.0,1.3)
        s(n,0,c(4),rev,1,1.12,1,'f'); s(P('trab'),.3,rev,c(6),1.15,1); s('5075219',2.5,c(6),c(7),1.05,1.2); s(P('dono'),.5,c(7),c(8)); s(P('sorri'),.5,c(8),c(10)); cortes(c(10),c(11),3); s(P('dono'),.5,c(11),c(12),1,1.07); s(P('dono'),.3,c(12),TOT,1,1.07)
        r['tras']=[(c(4),rev,'E AGORA?',n,330,184)]
        r['ui']=[('palavra',max(0,T[i]-.04),c(4) if i==3 else T[i+1]-.08,palavras[i]) for i in range(4)]+[('logo',rev,rev+1.35,''),('aprova',c(6)+.05,c(7),'99'),('aprova',c(7)+.02,c(8),str(T[7]+.25)),('chat',c(8)+.08,c(10),g['preco']+'|Oi! Já te mando o preço.'),('agenda',c(11)+.08,c(12),''),('cta',c(12)+.05,TOT,botao)]
    elif hist=='fome':
        rev=c(7); n=P('fome',True); s('37360771',.2,0,c(1),1,1.14,1,'f'); s(P('fome'),.5,c(1),c(2),1,1.1,1,'f'); s(n,.5,c(2),c(4),1,1.08,1,'f'); s(P('trab'),.3,c(4),c(5),1,1.1,1.2,'f'); s('16356373',2,c(5),c(6),1,1.1,1,'f'); s('5780020',3.6,c(6),rev,1,1.1,1,'f')
        m=min(rev+1.1,c(8)-.8); s(P('trab'),.5,rev,m,1.15,1.05); s(P('trab'),.5,m,c(8),1.05,1.15); s(P('dono'),.3,c(8),c(9),1,1.08); s(P('come'),.5,c(9),c(10),1,1.07); s(P('dono'),0,c(10),TOT,1,1.07)
        r['tras']=[(c(2),c(4),'FOME',n,330,330)]
        r['ui']=[('pino',.2,c(2)-.1,''),('busca',c(4)+.05,c(6),'pizza perto de mim'),('carimbo',T[6],rev,'PEDIU NO<br>OUTRO'),('logo',rev,m,''),('artes',m,c(8),g['artes']),('aprova',c(8)+.02,c(9),str(T[8]+.45)),('agenda',c(9)+.06,c(10),''),('cta',c(10)+.05,TOT,botao)]
    elif hist=='domingo':
        rev=c(7); n=P('familia',True); s(n,0,0,c(2)); s(P('familia'),.2,c(2),c(3),1,1.1,1,'f'); s(P('familia'),.2,c(3),c(4),1,1.08,1,'f'); s(P('familia'),.2,c(4),c(5),1.05,1.12,1,'f'); s(P('familia'),.2,c(5),c(6),1,1.08,1,'f'); s('7351040',5,c(6),rev,1.15,1.25,1,'f')
        s(P('familia'),.5,rev,c(8),1.1,1); s(P('familia'),.5,c(8),c(9),1,1.07); s(P('dono'),.5,c(9),c(11),1,1.08); s(P('familia'),.5,c(11),TOT,1,1.06)
        r['tras']=[(0,c(2),'DOMINGO',n,330,182)]
        r['ui']=[('notifs',T[2]+.2,rev,[T[2]+.25,T[4]]+[T[5]-.06+i*.1 for i in range(8)]),('logo',rev,rev+1.05,''),('chat',rev+.95,c(8)-.05,'Vocês abrem amanhã?|Abrimos sim, às 9h!'),('conversas',c(9)+.08,c(11),''),('cta',c(11)+.05,TOT,botao)]
    elif hist=='duas':
        # lojas do topo e de baixo: (cena, quanto sobe a imagem para o rosto ficar na janela)
        rev=c(6); par=random.choice(((('8322524',-430),('7679417',-330)),(('7288127',-60),('8308012',-190)),(('7667426',-330),('5704767',-90)),(('40233179',-220),('7680431',-330)),(('8844343',-180),('7287512',-60))))
        r['par']=par; s(par[0][0],0,0,rev); s(P('dono'),.3,rev,c(8),1.1,1); s(P('dono'),.3,c(8),c(9),1,1.06); cortes(c(9),c(10),3); s(P('dono'),.5,c(10),TOT,1,1.07)
        r['ui']=[('duas',0,rev,[T[3]+.02,T[4]+.02,T[5]]),('logo',rev,rev+1.1,''),('aprova',rev+1.05,c(8),str(E[7]-.35)),('agenda',c(8)+.06,c(9),''),('cta',c(10)+.05,TOT,botao)]
    else: sys.exit('história desconhecida: '+hist)
    r['shots']=S; r['rev']=rev; f=campos.get('formato'); r['formato']=f if f in FORMATOS else random.choice(FORMATOS)
    if hist=='duas' and r['formato']=='dividida': r['formato']='cinema'
    r['cor']=CORES.get(campos.get('cor')) or random.choice(list(CORES.values()))
    # segundo lado da tela dividida: o negócio (parado antes do Nexus, trabalhando depois)
    r['lado']=[]
    if r['formato']=='dividida':
        q=0; pre=['6115073','38410501','5075219']
        while q<TOT-.01:
            d=min(rev if q<rev-.01 else TOT,q+(rev/3 if q<rev-.01 else 2.1)); d=TOT if TOT-d<.7 and q>=rev-.01 else d
            k=pre[len(r['lado'])%3] if q<rev-.01 else P('trab'); r['lado'].append((k,(1 if k=='38410501' else 2.5 if k=='6115073' else .3)+BANCO.get(k,{}).get('ini',0),round(q,3),round(d,3),1.05,1.15,1,'f' if q<rev-.01 else 'q')); q=d
    return r
def usados(r):
    u={}
    for c,en,a,b,_,_,v,_ in r['shots']+r['lado']: u[c]=max(u.get(c,0),en+(b-a)*v+.2)
    for c,_ in r.get('par',()): u[c]=8
    return u
def sons(r):
    S=[[max(0,s[2]-.12),'vento',.9] for s in r['shots'][1:]]+[[max(0,r['rev']-.6),'subida',1.3],[r['rev'],'batida',1.5]]
    for n,a,b,x in r['ui']:
        if n in('palavra','pino'): S.append([a,'batida',.9])
        if n=='carimbo': S.append([a,'batida',1.4])
        if n=='chat': S+=[[a,'toque',1.2],[a+.75,'brilho',1.2]]
        if n=='balao': S.append([a,'toque',1.2])
        if n=='espera': S+=[[a+i*.17,'toque',.7] for i in range(6)]
        if n=='aprova' and float(x)<90: S+=[[float(x),'toque',1.5],[float(x)+.06,'brilho',1.2]]
        if n=='agenda': S+=[[a+.1+i*.09,'toque',.5] for i in range(6)]
        if n=='notifs': S+=[[q,'toque',1.2 if i<2 else .8] for i,q in enumerate(x)]
        if n=='busca': S+=[[a+.95+i*.17,'toque',.9] for i in range(3)]
        if n=='duas': S+=[[.15,'batida',1.2],[x[0],'brilho',1.2],[x[1],'batida',1.3],[x[2],'vento',1.2]]
        if n=='cta': S.append([a+.15,'brilho',1.3])
    for a,*_ in r['tras']: S.append([a+.12,'batida',1])
    return [[round(a,3),t,min(1.5,v)] for a,t,v in S if a<r['tot']]
cl=lambda x:max(0,min(1,x)); out=lambda x:1-(1-cl(x))**4; inn=lambda x:cl(x)**3
def back(x): x=cl(x); return 1+2.3*(x-1)**3+1.3*(x-1)**2
IG=(AQUI/'instagram.svg').read_text().replace('<svg','<svg fill="currentColor"'); IG=re.sub('<title>.*?</title>','',IG)
CSS='''@font-face{font-family:M;src:url(ASSETS/Montserrat.ttf);font-weight:100 900}*{margin:0;box-sizing:border-box}body{width:1080px;height:1920px;overflow:hidden;background:#000;font-family:M;color:#fff}.a{position:absolute}.f{left:0;top:0;width:1080px;height:1920px}
.cap{left:60px;right:60px;top:1150px;height:230px;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:900;line-height:1.05;letter-spacing:-.02em;text-shadow:0 6px 26px rgba(0,0,0,.8),0 2px 5px rgba(0,0,0,.7)}
.g{background:rgba(255,255,255,.96);color:#0e1729;border-radius:44px;box-shadow:0 40px 90px rgba(0,0,0,.55)}.av{border-radius:50%;background-size:cover;background-position:50% 30%}'''
def clipframe(c,t):
    n=NQ[c]; return min(n,max(1,int(t*FPS)+1))
def shot(s,t,extra=''):
    c,en,a,b,z0,z1,v,tom=s; p=cl((t-a)/(b-a)); n=clipframe(c,en+(t-a)*v); z=z0+(z1-z0)*p; z+=.12*(1-out((t-a)/.28))
    L=LUZ.get(c,110)
    flt=f'contrast(1.12) saturate(.72) brightness({max(.66,min(1.7,95/L)):.2f})' if tom=='f' else f'contrast(1.07) saturate(1.14) brightness({max(.92,min(1.3,112/L)):.2f})'
    return n,z,flt
def cap(t,F,acc='#57B6FF',topo=1150,claro=False):
    for i,(a,b,ws) in enumerate(F):
        fim=min(b+.28,F[i+1][0]-.03 if i+1<len(F) else 99)
        if not(a-.05<=t<fim) or not ws: continue
        nl=sum(len(w[0])+1 for w in ws); sz=104 if nl<24 else 92 if nl<32 else 84 if nl<46 else 72; h=''
        for w,tt,on in ws:
            q=(t-tt+.05)/.16; o=cl(q*2); e=out(q)
            h+=f'<span style="display:inline-block;margin:0 .13em;opacity:{o:.2f};transform:translateY({46*(1-e):.0f}px) scale({(1.35-.35*e) if on else 1:.3f});filter:blur({8*(1-e):.1f}px);{f"color:{acc}" if on else ""}">{html.escape(w)}</span>'
        yy='top:845px;' if any(u[0]=='duas' and t<u[2] for u in UIS) else f'top:{topo}px;'+('color:#0E1729;text-shadow:none;' if claro else '')
        return f'<div class="a cap" style="{yy}font-size:{sz}px"><div>{h}</div></div>'
    return ''
def av(n): return f'background-image:url(ASSETS/banco/rosto-{n}.jpg)'
def caixa(t,a,b,top,w,inner,rot=0,lado=0,st=''):
    e=out((t-a)/.32); s=inn((t-(b-.2))/.2); x=(1080-w)/2+lado*700*(1-e); y=top+(0 if lado else 260*(1-e))+1000*s
    return f'<div class="a g" style="left:{x:.1f}px;top:{y+5*math.sin(t*2):.1f}px;width:{w}px;transform:rotate({rot*(1-e)*6+rot*1.2:.2f}deg) scale({1.18-.18*e:.3f});opacity:{cl((t-a)/.08):.2f};filter:blur({14*(1-e)+10*s:.1f}px);{st}">{inner}</div>'
def ui(k,t,a,b,x,r):
    if not(a<=t<b): return ''
    if k=='palavra':
        e=out((t-a)/.18); return f'<div class="a" style="left:0;right:0;top:{1235 if r['formato']=='moldura' else 1345 if r['formato']=='celular' else 1148 if r['formato']=='dividida' else 1090}px;text-align:center;font-weight:900;font-size:{190 if len(x)<7 else 172}px;letter-spacing:-.04em;transform:scale({1.5-.5*e+.05*(t-a):.3f});opacity:{cl((t-a)/.06):.2f};filter:blur({16*(1-e):.1f}px);text-shadow:0 10px 50px rgba(0,0,0,.6)">{x}</div>'
    if k=='balao':
        n=int(len(x)*cl((t-a-.15)/.75)); return caixa(t,a,b,760,820,f'<div style="display:flex;gap:26px;align-items:center;padding:34px 38px"><div class=av style="width:110px;height:110px;flex:none;{av(r["quem"][1])}"></div><div><div style="font-weight:700;font-size:32px;color:#5b6475">{r["quem"][0]} · 22:47</div><div style="font-weight:800;font-size:46px;line-height:1.15;margin-top:6px;min-height:106px">{x[:n]}<span style="opacity:{.9 if int(t*6)%2 else 0}">|</span></div></div></div>',-1)
    if k=='espera':
        H=['22:58','23:30','00:15','01:40','04:10','08:00']; i=min(5,int((t-a)/.17)); e=out((t-a)/.25)
        return f'<div class=a style="left:0;right:0;top:360px;text-align:center;opacity:{cl((t-a)/.1)}"><div style="font-weight:900;font-size:210px;letter-spacing:-.05em;font-variant-numeric:tabular-nums;transform:scale({1.3-.3*e})">{H[i]}</div><div style="font-weight:800;font-size:44px;color:#FF8A7A">sem resposta</div></div>'
    if k=='carimbo':
        e=out((t-a)/.16); return f'<div class=a style="left:0;right:0;top:640px;text-align:center"><span style="display:inline-block;border:14px solid #FF4D3D;color:#FF4D3D;background:rgba(10,5,5,.45);border-radius:26px;padding:22px 46px;font-weight:900;font-size:104px;line-height:1;transform:rotate(-7deg) scale({2.2-1.2*e+.02*math.sin(t*5):.3f});opacity:{cl((t-a)/.05)};filter:blur({10*(1-e):.1f}px)">{x}</span></div>'
    if k=='logo':
        e=out((t-a)/.3); s=inn((t-(b-.28))/.28); return f'<div class="a f" style="background:radial-gradient(circle at 50% 38%,rgba(40,130,255,{.55*(1-s)*cl((t-a)/.1):.2f}),transparent 62%)"></div><div class=a style="left:0;right:0;top:{430-900*s:.0f}px;text-align:center;transform:scale({1.9-.9*e+.05*(t-a):.3f});filter:blur({18*(1-e)+12*s:.1f}px);opacity:{cl((t-a)/.06)}"><img src="ASSETS/nexus-marca.png" style="width:470px;height:470px;object-fit:contain;filter:drop-shadow(0 0 60px rgba(70,160,255,.9))"><div style="font-weight:900;font-size:118px;letter-spacing:.1em;text-shadow:0 8px 40px rgba(0,0,0,.7);margin-top:-10px">NEXUS</div></div>'
    if k=='chat':
        p,q=x.split('|'); d=.75; h=''
        for tx,a2,me in((p,a,0),(q,a+d,1)):
            if t<a2: continue
            e=out((t-a2)/.28); s=inn((t-(b-.2))/.2)
            h+=f'<div class=a style="{"right" if me else "left"}:70px;top:{(878 if me==0 else 1006)+1000*s:.0f}px;max-width:790px;padding:30px 42px;border-radius:48px;border-bottom-{"right" if me else "left"}-radius:12px;background:{"#2F9BFF" if me else "#fff"};color:{"#fff" if me else "#0e1729"};font-weight:800;font-size:46px;line-height:1.18;box-shadow:0 30px 70px rgba(0,0,0,.5);transform-origin:{"100%" if me else "0"} 100%;transform:scale({1.35-.35*e:.3f});opacity:{cl((t-a2)/.07):.2f};filter:blur({9*(1-e):.1f}px)">{tx}</div>'
        return h
    if k=='aprova':
        tq=float(x); ok=t>=tq; pr=1-.07*math.exp(-((t-tq)/.07)**2); q=out((t-tq+.6)/.5)
        inner=f'<div style="padding:30px"><div style="display:flex;gap:20px;align-items:center;margin-bottom:22px"><img src="ASSETS/nexus-marca.png" style="width:70px;height:70px;object-fit:contain"><div style="font-weight:900;font-size:38px">Post de amanhã</div><div style="margin-left:auto;font-weight:700;font-size:30px;color:#5b6475">09:00</div></div><div style="height:330px;border-radius:28px;background:linear-gradient(180deg,transparent 45%,rgba(0,0,0,.65)),url(ASSETS/banco/post-{r['post'][0]}.jpg) 50% 55%/cover;position:relative"><div class=a style="left:30px;bottom:24px;color:#fff;font-weight:900;font-size:50px;line-height:1.05">{r['post'][1]}</div></div><div style="margin-top:22px;height:116px;border-radius:30px;display:grid;place-items:center;font-weight:900;font-size:50px;color:#fff;background:{"#16B862" if ok else "#1E86F5"};transform:scale({pr:.3f})">{"✓ Aprovado" if ok else "Aprovar"}</div></div>'
        esq=210 if float(x)>90 else 48; h=caixa(t,a,b,505,660,inner,0,0).replace('left:210.0px',f'left:{esq}px')
        if tq-.6<t<tq+.14: h+=f'<div class=a style="left:{esq+550-190*q:.0f}px;top:{1260-245*q:.0f}px;width:104px;height:104px;border-radius:50%;background:rgba(255,255,255,.8);border:6px solid #fff;box-shadow:0 12px 36px rgba(0,0,0,.5);transform:scale({.78 if abs(t-tq)<.08 else 1})"></div>'
        if ok and t<tq+.55:
            w=(t-tq)/.55; h+=f'<div class=a style="left:{esq+330-420*w:.0f}px;top:{1048-420*w:.0f}px;width:{840*w:.0f}px;height:{840*w:.0f}px;border-radius:50%;border:8px solid #41E08A;opacity:{(1-w)*.8:.2f}"></div>'
        return h
    if k=='agenda':
        dias=['SEG','TER','QUA','QUI','SEX','SÁB']; P=r['semana']
        g=''.join(f'<div style="position:relative;height:228px;border-radius:26px;background:url(ASSETS/banco/post-{P[i]}.jpg) center/cover;transform:scale({1.3-.3*out((t-a-.1-i*.09)/.25):.3f});opacity:{cl((t-a-.1-i*.09)/.08):.2f}"><div class=a style="left:12px;top:12px;background:#0e1729;color:#fff;font-weight:900;font-size:26px;border-radius:12px;padding:6px 14px">{d}</div><div class=a style="right:-10px;bottom:-10px;width:64px;height:64px;border-radius:50%;background:#16B862;border:5px solid #fff;display:grid;place-items:center;font-weight:900;font-size:36px;color:#fff;transform:scale({back((t-a-.55-i*.1)/.25) if t>a+.55+i*.1 else 0:.2f})">✓</div></div>' for i,d in enumerate(dias))
        return caixa(t,a,b,440,820,f'<div style="padding:34px"><div style="display:flex;align-items:center;gap:20px;margin-bottom:26px"><div style="width:72px;height:72px;color:#0e1729">{IG}</div><div style="font-weight:900;font-size:44px">Sua semana no ar</div></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:20px">{g}</div></div>')
    if k=='perfil':
        s=inn((t-(b-.45))/.35); g=''.join(f'<div style="height:190px;background:url(ASSETS/banco/post-{n}.jpg) center/cover;filter:grayscale(1) brightness(.75)"></div>' for n in('05','10','14'))
        return f'<div style="position:absolute;inset:0;transform:translateX({-1300*s:.0f}px) rotate({-8*s:.1f}deg);filter:blur({14*s:.0f}px)">'+caixa(t,a,99,400,800,f'<div style="padding:36px 0 0"><div style="display:flex;gap:28px;align-items:center;padding:0 36px 28px"><div style="width:140px;height:140px;border-radius:50%;background:url(ASSETS/banco/post-{r["negocio"][2]}.jpg) center/cover;filter:grayscale(1)"></div><div><div style="font-weight:900;font-size:44px">{r["negocio"][0]}</div><div style="font-weight:600;font-size:31px;color:#5b6475">{r["negocio"][1]}</div></div></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">{g}</div><div style="padding:32px 36px 38px;text-align:center"><div style="font-weight:700;font-size:34px;color:#5b6475">última postagem</div><div style="font-weight:900;font-size:88px;line-height:1.05;color:#E5392B;transform:scale({1+.25*(1-out((t-a-1.1)/.25)) if t>a+1.1 else 1:.3f})">há 3 meses</div></div></div>')+'</div>'
    if k=='artes':
        h=''
        for i,(n,tx,rt,xx) in enumerate([tuple(q.split(':'))+w for q,w in zip(x.split('|'),((-7,60),(6,520),(-1,290)))]):
            a2=a+.05+i*.16
            if t<a2: continue
            e=out((t-a2)/.3); s=inn((t-(b-.2))/.2)
            h+=f'<div class=a style="left:{xx}px;top:{(440 if i<2 else 500)+1200*s:.0f}px;width:500px;height:620px;border-radius:36px;border:10px solid #fff;background:linear-gradient(180deg,transparent 50%,rgba(0,0,0,.7)),url(ASSETS/banco/post-{n}.jpg) center/cover;box-shadow:0 40px 90px rgba(0,0,0,.55);transform:rotate({rt+14*(1-e):.1f}deg) scale({1.5-.5*e:.3f});opacity:{cl((t-a2)/.06):.2f};filter:blur({12*(1-e):.0f}px)"><div class=a style="left:34px;bottom:30px;font-weight:900;font-size:58px;line-height:1.02">{tx}</div></div>'
        return h
    if k=='legenda':
        n=int(len(x)*cl((t-a-.1)/.75))
        return caixa(t,a,b,640,820,f'<div style="padding:40px 44px"><div style="font-weight:700;font-size:32px;color:#5b6475;margin-bottom:12px">Legenda</div><div style="font-weight:800;font-size:46px;line-height:1.25;min-height:232px">{x[:n]}<span style="color:#1E86F5">|</span></div></div>',1)
    if k=='pino':
        e=out((t-a)/.25); s=inn((t-(b-.2))/.2); d=max(0,200-int(60*(t-a)/(b-a))); o=''.join(f'<div class=a style="left:{540-w/2:.0f}px;top:{600-w/2:.0f}px;width:{w:.0f}px;height:{w:.0f}px;border-radius:50%;border:7px solid #57B6FF;opacity:{1-w/620:.2f}"></div>' for w in [((t*.8+z/3)%1)*600 for z in range(3)])
        return f'<div class="a f" style="opacity:{1-s}">{o}<div class=a style="left:440px;top:500px;width:200px;height:200px;border-radius:50% 50% 50% 0;transform:rotate(-45deg) scale({1.6-.6*e:.2f});background:linear-gradient(135deg,#57B6FF,#1E7CF0);box-shadow:0 30px 70px rgba(0,0,0,.6)"></div><div class=a style="left:440px;top:556px;width:200px;text-align:center;font-weight:900;font-size:56px">{d} m</div></div>'
    if k=='busca':
        n=int(len(x)*cl((t-a-.05)/.75)); h=caixa(t,a,b,430,860,f'<div style="display:flex;align-items:center;gap:24px;padding:34px 42px"><svg width=64 height=64 viewBox="0 0 24 24" fill=none stroke="#1E86F5" stroke-width=3 stroke-linecap=round><circle cx=10.5 cy=10.5 r=6.5 /><path d="M15.5 15.5L21 21"/></svg><div style="font-weight:800;font-size:52px">{x[:n]}<span style="color:#1E86F5">|</span></div></div>')
        for i,(nm,st,img) in enumerate((('Pizzaria da praça','postou hoje','02'),('Forno e massa','postou ontem','16'),('Seu negócio','nada encontrado',''))):
            a2=a+.95+i*.17
            if t<a2: continue
            e=out((t-a2)/.25); s=inn((t-(b-.2))/.2); ult=img==''
            h+=f'<div class="a g" style="left:110px;width:860px;top:{600+i*172+260*(1-e)+1000*s:.0f}px;display:flex;align-items:center;gap:28px;padding:22px 28px;opacity:{cl((t-a2)/.06)};{"background:rgba(40,12,12,.92);color:#fff;border:5px solid #FF4D3D" if ult else ""}"><div style="width:104px;height:104px;border-radius:26px;background:{"#5a2320" if ult else f"url(ASSETS/banco/post-{img}.jpg) center/cover"};display:grid;place-items:center;font-weight:900;font-size:60px">{"?" if ult else ""}</div><div><div style="font-weight:900;font-size:44px">{nm}</div><div style="font-weight:700;font-size:33px;color:{"#FF9A8F" if ult else "#16A052"}">{st}</div></div></div>'
        return h
    if k=='notifs':
        N=[(z,q,f) for z,(q,f) in zip(x,r['avisos'])]
        vis=[q for q in N if t>=q[0]]; s=inn((t-(b-.25))/.25); h=''
        for z,(t0,q,f) in enumerate(reversed(vis)):
            if z>4: break
            e=out((t-t0)/.24); ty=430+z*138-(138*(1-e) if z else 0)
            h+=f'<div class="a g" style="left:130px;width:820px;top:{ty-900*s:.0f}px;padding:20px 26px;display:flex;align-items:center;gap:24px;transform:scale({(1.3-.3*e) if z==0 else 1-z*.02:.3f}) rotate({math.sin(t*38)*(1-cl((t-t0)/.35))*2:.2f}deg);opacity:{cl((t-t0)/.06)*(1-z*.1):.2f}"><div class=av style="width:82px;height:82px;flex:none;{av(f)}"></div><div style="font-weight:800;font-size:42px">{q}</div><div style="margin-left:auto;font-weight:700;font-size:28px;color:#5b6475">agora</div></div>'
        c=len(vis); ul=vis[-1][0] if vis else a; e=out((t-ul)/.2)
        return h+f'<div class=a style="left:850px;top:{330-900*s:.0f}px;min-width:130px;height:130px;border-radius:65px;background:#FF3B30;display:grid;place-items:center;font-weight:900;font-size:70px;box-shadow:0 20px 50px rgba(255,60,50,.5);transform:scale({1.5-.5*e:.2f})">{c}</div>' if vis else ''
    if k=='conversas':
        L=''.join(f'<div style="display:flex;align-items:center;gap:24px;padding:20px 0;border-top:3px solid #E8EDF5;opacity:{cl((t-a-.2-i*.16)/.1)};transform:translateX({120*(1-out((t-a-.2-i*.16)/.25)):.0f}px)"><div class=av style="width:96px;height:96px;flex:none;{av(f)}"></div><div><div style="font-weight:900;font-size:38px">{nm}</div><div style="font-weight:600;font-size:32px;color:#5b6475">{q}</div></div><div style="margin-left:auto;background:#16B862;color:#fff;font-weight:900;font-size:28px;border-radius:99px;padding:12px 22px">✓ respondido</div></div>' for i,(nm,q,f) in enumerate((('Camila',r['avisos'][0][0],'07'),('Rafael',r['avisos'][1][0],'10'),('Denise',r['avisos'][2][0],'03'))))
        return caixa(t,a,b,500,900,f'<div style="padding:36px 40px 22px"><div style="display:flex;align-items:center;gap:20px;margin-bottom:22px"><img src="ASSETS/nexus-marca.png" style="width:72px;height:72px;object-fit:contain"><div style="font-weight:900;font-size:46px">Conversas de domingo</div></div>{L}</div>')
    if k=='duas':
        g=out((t-x[2])/.5); H=960+330*g; pi=out(t/.35); cz=cl((t-x[1])/.4); h=''
        for z,(c,sobe) in enumerate(r['par']):
            n=clipframe(c,t*min(.85,7.8/b)); y=0 if z==0 else H; al=H if z==0 else 1920-H; sat=1.15 if z==0 else 1-.95*cz; br=1 if z==0 else 1-.35*cz
            dx=(-1 if z==0 else 1)*1080*(1-out((t-z*.12)/.4)) if t<1 else 0
            h+=f'<div class=a style="left:{dx:.0f}px;top:{y:.0f}px;width:1080px;height:{al:.0f}px;overflow:hidden"><img class=a src="FR/{c}/{n:04d}.jpg" style="left:0;top:{sobe}px;width:1080px;transform:scale({1.04+.012*t:.3f});filter:saturate({sat:.2f}) brightness({br:.2f})"></div>'
        h+=f'<div class=a style="left:0;right:0;top:{H-6:.0f}px;height:12px;background:#fff"></div><div class="a f" style="background:linear-gradient(180deg,transparent 34%,rgba(0,0,0,.62) 46%,rgba(0,0,0,.62) 56%,transparent 68%)"></div>'
        for t0,tx,cor,y in((x[0],'postou hoje','#16B862',210),(x[1],'último post: outubro','#E5392B',1560)):
            if t>=t0: e=out((t-t0)/.22); h+=f'<div class=a style="left:0;right:0;top:{y}px;text-align:center"><span style="display:inline-block;background:{cor};border-radius:99px;padding:24px 50px;font-weight:900;font-size:56px;box-shadow:0 24px 60px rgba(0,0,0,.5);transform:scale({1.7-.7*e:.2f});opacity:{cl((t-t0)/.05)}">{tx}</span></div>'
        return h
    if k=='cta':
        e=out((t-a)/.3); pu=1+.03*math.sin((t-a)*6.5)
        return f'<div class="a f" style="background:linear-gradient(180deg,transparent 45%,rgba(4,10,26,.82) 75%)"></div><div class=a style="left:0;right:0;top:{905+200*(1-e):.0f}px;text-align:center;opacity:{cl((t-a)/.08)}"><img src="ASSETS/nexus-marca.png" style="width:220px;height:220px;object-fit:contain;filter:drop-shadow(0 0 40px rgba(70,160,255,.8))"></div><div class=a style="left:0;right:0;top:1445px;text-align:center;transform:scale({pu*(1.3-.3*out((t-a-.15)/.25)):.3f});opacity:{cl((t-a-.15)/.06):.2f}"><span style="display:inline-block;background:linear-gradient(180deg,#49A9FF,#1E7CF0);border-radius:99px;padding:38px 84px;font-weight:900;font-size:72px;box-shadow:0 24px 70px rgba(30,120,240,.65)">{html.escape(x)}</span></div>'
UIS=[]
def clipe(S,t,borrar=0,forca=1):
    """Cena do momento com chicote nas trocas. Devolve o html, o filtro e a transformação (para a pessoa recortada)."""
    i=max(j for j,s in enumerate(S) if t>=s[2]-1e-6); s=S[i]; n,z,flt=shot(s,t); d=1 if i%2 else -1
    q=(t-s[2])/.17 if i else 1; x=d*380*(1-out(q)) if q<1 else 0; bl=22*(1-out(q)) if q<1 else 0
    if i+1<len(S):
        w=(t-(S[i+1][2]-.1))/.1
        if w>0: x+=-(1 if (i+1)%2 else -1)*300*inn(w); bl+=18*inn(w)
    x*=forca; bl=max(bl*forca,borrar); tr=f'transform:translateX({x:.0f}px) scale({z*(1+abs(x)/900):.4f});transform-origin:50% 40%'
    return f'<div class="a f" style="filter:{flt} blur({bl:.1f}px);{tr}"><img class="a f" src="FR/{s[0]}/{n:04d}.jpg"></div>',flt,tr,bl,i
def frame(r,t):
    global UIS; UIS=r['ui']; fo=r['formato']; acc,accE,esc,cla=r['cor']; pre=t<r['rev']; bor=0
    for u in r['ui']:
        if u[0] in('agenda','perfil','legenda','conversas') and u[1]<=t<u[2]: bor=max(bor,9*out((t-u[1])/.3)*(1-inn((t-u[2]+.2)/.2)))
    h,flt,tr,bl,i=clipe(r['shots'],t,bor)
    for a,b,tx,c,top,sz in r['tras']:
        if a<=t<b:
            e=out((t-a-.12)/.3); m=f'MT/{c}/{clipframe(c,[q for q in r["shots"] if q[0]==c and abs(q[2]-a)<.01][0][1]+(t-a)):04d}.png'; am=tx=='DOMINGO'
            h+=f'<div class=a style="left:-60px;right:-60px;top:{r.get("topo",top)}px;text-align:center;font-weight:900;font-size:{sz}px;line-height:.95;letter-spacing:-.05em;color:{"#FFD23F" if am else "#fff"};{"filter:drop-shadow(0 8px 20px rgba(0,0,0,.5));" if am else ""}transform:scale({1.5-.5*e+.05*(t-a):.3f});opacity:{cl((t-a-.12)/.08):.2f};filter:blur({20*(1-e):.0f}px);text-shadow:0 0 70px rgba(255,255,255,.35)">{tx}</div>'
            if (TMP/m.replace('MT','mt')).exists(): h+=f'<div class="a f" style="filter:{flt} blur({bl:.1f}px);{tr}"><img class="a f" src="{m}"></div>'
    cheio=any(u[0]=='duas' and t<u[2] for u in r['ui'])
    sombra='linear-gradient(180deg,rgba(0,0,0,.28),transparent 18%,transparent 52%,rgba(0,0,0,.5) 72%,rgba(0,0,0,.6))' if fo=='cinema' or cheio else 'linear-gradient(180deg,rgba(0,0,0,.3),transparent 22%,transparent 70%,rgba(0,0,0,.35))'
    h+=f'<div class="a f" style="background:radial-gradient(ellipse 85% 70% at 50% 45%,transparent 55%,rgba(0,0,0,.45)),{sombra}"></div>'
    if pre and r['shots'][i][7]=='f': h+=f'<div class="a f" style="background:{esc};mix-blend-mode:soft-light;opacity:.6"></div>'
    l=(t-r['rev'])/1.1; cta=[u for u in r['ui'] if u[0]=='cta'][0]; cc=out((t-cta[1])/.45)  # no final, todo formato abre para a tela cheia
    topo,claro,ac,marca=1150,False,acc,'#fff'
    jan=lambda x,y,w,a,esc_,dy,raio,mais='':f'<div class=a style="left:{x:.1f}px;top:{y:.1f}px;width:{w:.1f}px;height:{a:.1f}px;overflow:hidden;border-radius:{raio:.0f}px;{mais}"><div class=a style="left:{(w-1080*esc_)/2:.1f}px;top:{dy:.1f}px;width:1080px;height:1920px;transform-origin:0 0;transform:scale({esc_:.4f})">{h}</div></div>'
    mix=lambda a,b:a+(b-a)*cc; foco=lambda c,jan_,folga:-max(0,min(1920-jan_,(BANCO.get(c,{}).get('cab') or OBJETOS.get(c,.12))*1920-folga)); atual=r['shots'][i][0]
    if cheio or fo=='cinema': corpo=h
    elif fo=='moldura':
        claro=not pre and cc<.5; fundo=esc if pre else cla; s0=r['shots'][i][2]; pop=1+.05*(1-out((t-s0)/.3)); rot=((-2.2,1.8,-1.2,2.4)[i%4])*(1-cc)*(1-.35*out((t-s0)/1.5))
        g=out((t-r['rev'])/.5) if not pre else 1
        corpo=f'<div class="a f" style="background:{esc}"></div>'+(f'<div class=a style="left:540px;top:700px;width:{2*1400*g:.0f}px;height:{2*1400*g:.0f}px;border-radius:50%;transform:translate(-50%,-50%);background:{cla}"></div>' if not pre else '')
        k=ac if pre else accE
        corpo+=f'<div class=a style="left:{-180+14*math.sin(t):.0f}px;top:{1530+18*math.cos(t*.9):.0f}px;width:620px;height:620px;border-radius:50%;background:{k};opacity:{.9*(1-cc):.2f}"></div><div class=a style="left:{760+12*math.cos(t):.0f}px;top:{60+14*math.sin(t*1.1):.0f}px;width:430px;height:430px;border-radius:50%;border:46px solid {k};opacity:{.9*(1-cc):.2f}"></div>'
        corpo+=jan(mix(70,0),mix(160,0),mix(940,1080),mix(1060,1920),mix(.9,1),mix(.9*foco(atual,1178,300),0),mix(56,0),f'transform:rotate({rot:.2f}deg) scale({pop:.3f});box-shadow:0 50px 110px rgba(0,0,0,.38);')
        ac=accE if claro else acc; marca='#0E1729' if claro else '#fff'; topo=1262 if cc<.5 else 1150
    elif fo=='celular':
        n,z,f2=shot(r['shots'][i],t); W,H=mix(640,1080),mix(1190,1920); X,Y=mix(220,0),mix(165,0)+(1-cc)*9*math.sin(t*1.7); bd=18*(1-cc); rt=(1-cc)*2.2*math.sin(t*.8+.6)
        corpo=f'<div class="a f" style="background:{esc}"></div><div class="a f" style="opacity:.55;filter:blur(46px) brightness(.75) saturate(1.3);transform:scale(1.25)"><img class="a f" src="FR/{r["shots"][i][0]}/{n:04d}.jpg"></div><div class="a f" style="background:linear-gradient(160deg,{accE}66,{esc}dd 65%)"></div>'
        corpo+=f'<div class="a f" style="transform:rotate({rt:.2f}deg);transform-origin:540px 760px"><div class=a style="left:{X-bd:.1f}px;top:{Y-bd:.1f}px;width:{W+2*bd:.1f}px;height:{H+2*bd:.1f}px;border-radius:{mix(92,0):.0f}px;background:#0A0D14;box-shadow:0 0 0 {3*(1-cc):.1f}px #5b6475,0 70px 140px rgba(0,0,0,.6)"></div>'+jan(X,Y,W,H,mix(.63,1),mix(-10,0),mix(76,0))
        seg=len(r['shots']); pr=''.join(f'<i style="flex:1;height:6px;border-radius:4px;background:rgba(255,255,255,{.95 if q<=i else .35})"></i>' for q in range(min(seg,8)))
        corpo+=f'<div class=a style="left:{X+34:.0f}px;top:{Y+30:.0f}px;width:{W-68:.0f}px;opacity:{1-cc:.2f}"><div style="display:flex;gap:7px">{pr}</div><div style="display:flex;align-items:center;gap:14px;margin-top:20px;font-weight:800;font-size:28px"><span style="width:52px;height:52px;color:#fff;display:block">{IG}</span>{r["negocio"][0]}</div></div></div>'
        topo=1400 if cc<.5 else 1150
    else:  # dividida: o cliente em cima, o negócio embaixo
        hb,*_=clipe(r['lado'],t,0,.6); A=mix(1130,1920); B=1400; li=[q for q in r['lado'] if t>=q[2]-1e-6][-1][0]
        corpo=f'<div class="a f" style="background:{esc}"></div><div class=a style="left:0;top:{B}px;width:1080px;height:{1920-B}px;overflow:hidden"><div class=a style="left:0;top:{foco(li,520,70):.0f}px;width:1080px;height:1920px">{hb}</div></div>'+jan(0,0,1080,A,1,mix(foco(atual,1130,300),0),0)
        corpo+=f'<div class=a style="left:0;right:0;top:{1130+1400*cc:.0f}px;height:270px;background:{esc if pre else accE};border-top:12px solid {acc};border-bottom:12px solid {acc}"></div>'
        topo=1150; ac=acc if pre else '#FFE14D'
        if cc>=.5: ac=acc
    h=corpo
    if 0<=l<1: h+=f'<div class="a f" style="background:linear-gradient(105deg,transparent {l*130-45:.0f}%,{acc}88 {l*130-15:.0f}%,transparent {l*130+15:.0f}%);mix-blend-mode:screen"></div>'
    for u in r['ui']: h+=ui(u[0],t,u[1],u[2],u[3],r)
    if t<cta[1] and not any(u[0]=='logo' and u[1]<=t<u[2] for u in r['ui']): h+=f'<div class=a style="left:56px;top:{64 if fo!="celular" else 52}px;display:flex;align-items:center;gap:14px;opacity:.95;color:{marca}"><img src="ASSETS/nexus-marca.png" style="width:78px;height:78px;object-fit:contain"><span style="font-weight:900;font-size:36px;letter-spacing:.12em;{"" if claro else "text-shadow:0 3px 14px rgba(0,0,0,.7)"}">NEXUS</span></div>'
    h+=cap(t,r['fala'],ac,topo,claro); return h

norm=lambda t:re.sub(r'[^a-z0-9]','',''.join(ch for ch in unicodedata.normalize('NFD',t.lower()) if unicodedata.category(ch)!='Mn'))
def falas(campos,padrao,linhas):
    """Junta o texto de cada linha com o tempo de cada palavra. Destaque azul: o * do texto pronto; em texto mudado, a última palavra."""
    T=[float(x) for x in str(campos.get('temposCenas') or '').split(',') if x.strip()]; n=len(padrao)
    P=json.loads(campos.get('legendaPalavras') or '[]'); fimv=float(campos.get('duracaoAlvo') or 22)-1.8; Z=[float(x) for x in str(campos.get('finsCenas') or '').split(',') if x.strip()]
    if len(T)!=n: sys.exit(f'a fala precisa de {n} linhas e veio com {len(T)}')
    for i in range(1,n): T[i]=max(T[i],T[i-1]+.35)
    F=[];E=[];k=0
    for i in range(n):
        ws=linhas[i].split(); ini=T[i]; prox=T[i+1] if i+1<n else fimv+.1; tem=P[k:k+len(ws)]; k+=len(ws)
        if len(tem)==len(ws) and all(norm(a)==norm(b['palavra']) for a,b in zip(ws,tem)): tp=[min(prox-.05,max(ini,b['inicio'])) for b in tem]; fim=min(prox-.05,max(tp[-1]+.2,tem[-1]['fim']))
        else:
            tot=sum(len(w)+1 for w in ws) or 1; ac=0; tp=[]; fim=Z[i] if len(Z)==n else max(ini+.3,prox-.25)
            for w in ws: tp.append(ini+(fim-ini)*ac/tot); ac+=len(w)+1
        pad=padrao[i].split(); igual=[norm(w) for w in pad]==[norm(w) for w in ws]; on=[];lig=False
        for j,w in enumerate(pad if igual else ws):
            if igual: lig=lig or w.startswith('*'); on.append(lig); lig=lig and '*' not in w[1:]
            else: on.append(j==len(ws)-1)
        F.append((tp[0] if tp else ini,fim,list(zip(ws,tp,on)))); E.append(fim)
    return T,E,F
def arquivo(c,cenas):
    """Cena do banco: pasta local (branch banco-cenas-reels) ou, nas novas, direto do Pexels."""
    p=cenas/'c'/(c+'.mp4')
    if p.exists(): return str(p)
    u=BANCO.get(c,{}).get('url') or sys.exit('cena sem endereço: '+c); d=TMP/(c+'.mp4')
    subprocess.run(['curl','-fsSL','--retry','3','-A','Mozilla/5.0','--max-time','120','-o',str(d),f'https://videos.pexels.com/video-files/{u}.mp4'],check=True); return str(d)
def luz(p):
    import cv2; return max(20,float(cv2.imread(str(p),0).mean()))
def recortar(r,cenas):
    """Recorte da pessoa para a palavra passar atrás dela: pronto no banco ou feito na hora (isnet, um quadro sim, um não)."""
    import cv2,numpy as np
    for a,b,tx,c,top,tam in r['tras']:
        sh=[q for q in r['shots'] if q[0]==c and abs(q[2]-a)<.01][0]; quadros=sorted({clipframe(c,sh[1]+i/FPS) for i in range(int((b-a)*FPS)+2)}); z=cenas/'m'/(c+'.zip'); M={}
        if z.exists():
            with zipfile.ZipFile(z) as zz:
                nomes=set(zz.namelist())
                for n in quadros:
                    o=f'{int((n-1)*30/FPS)+1:04d}.jpg'
                    if o in nomes: M[n]=cv2.imdecode(np.frombuffer(zz.read(o),np.uint8),0)
        else:
            try:
                arq=os.environ.get('ISNET') or next((str(p) for p in pathlib.Path.home().glob('.u2net/isnet-general-use.onnx')),'')
                if not arq:
                    from rembg import new_session; new_session('isnet-general-use'); arq=str(pathlib.Path.home()/'.u2net'/'isnet-general-use.onnx')
                import onnxruntime as ort; S=ort.InferenceSession(arq,providers=['CPUExecutionProvider']); nn=S.get_inputs()[0].name
                for n in quadros[::2]:
                    im=cv2.imread(str(TMP/'fr'/c/f'{n:04d}.jpg')); q=cv2.resize(im[:,:,::-1],(1024,1024)).astype('float32')/255-.5
                    p=S.run(None,{nn:q.transpose(2,0,1)[None]})[0][0,0]; p=(p-p.min())/(p.max()-p.min()+1e-6); M[n]=(np.clip((cv2.resize(p,(540,960))-.1)/.75,0,1)*255).astype('uint8')
                for n in quadros[1::2]:
                    v=[M[k] for k in (n-1,n+1) if k in M]
                    if v: M[n]=(sum(k.astype('float32') for k in v)/len(v)).astype('uint8')
            except Exception as e: print('sem recorte:',e); M={}
        if not M: r['topo']=190; continue
        m0=M[min(M)]; col=np.flatnonzero((m0[:,135:405]>140).sum(1)>24); cabeca=(col[0]*2 if len(col) else 700)
        if not z.exists() or c=='7326699': r['topo']=int(max(170,min(900,cabeca-.62*tam)))  # a cabeça cobre metade da palavra
        (TMP/'mt'/c).mkdir(parents=True,exist_ok=True)
        for n,m in M.items(): cv2.imwrite(str(TMP/'mt'/c/f'{n:04d}.png'),np.dstack([cv2.imread(str(TMP/'fr'/c/f'{n:04d}.jpg')),cv2.resize(m,(1080,1920),interpolation=cv2.INTER_CUBIC)]),[cv2.IMWRITE_PNG_COMPRESSION,1])
def principal():
    global TMP,FPS,UIS
    ap=argparse.ArgumentParser(); ap.add_argument('campos'); ap.add_argument('saida'); ap.add_argument('--cenas',required=True); ap.add_argument('--fala'); ap.add_argument('--fps',type=int,default=30); ap.add_argument('--teste'); x=ap.parse_args(); FPS=x.fps
    campos=json.loads(pathlib.Path(x.campos).read_text()); pt=json.loads((AQUI/'pt.json').read_text()); hist=campos.get('historia') or 'noite'; ramo=campos.get('ramo') if campos.get('ramo') in RAMOS else 'geral'
    HI=pt['historias'][hist]; ramo=HI.get('ramo',ramo); tr=HI.get('trocas',{}).get(ramo,[]); padrao=tr+HI['linhas'][len(tr):]; random.seed(campos.get('sorte') or None); txt=[l.strip() for l in pathlib.Path(x.fala).read_text().splitlines() if l.strip()] if x.fala else []
    # a fala pode ser qualquer uma das versões prontas: o destaque azul vem da versão igual
    sem=lambda L:norm(' '.join(L)); padrao=next((v for v in HI.get('versoes',[]) if sem(v)==sem(txt)),padrao)
    linhas=txt if len(txt)==len(padrao) else [l.replace('*','') for l in padrao]
    T,E,F=falas(campos,padrao,linhas); r=montar(hist,ramo,T,E,campos.get('botao') or 'Link na bio',campos,[re.sub(r'[^\w ?!]','',l).upper().strip() for l in linhas[:4]]); r['fala']=F; print('formato:',r['formato'],'cenas:',' '.join(s[0] for s in r['shots']))
    if hist=='correria': r['fala']=F[4:]
    TMP=pathlib.Path(tempfile.mkdtemp(prefix='hist-')); cenas=pathlib.Path(x.cenas)
    for c,seg in usados(r).items():
        d=TMP/'fr'/c; d.mkdir(parents=True); subprocess.run(['ffmpeg','-v','error','-i',arquivo(c,cenas),'-t',f'{seg+.3:.2f}','-vf',f'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps={FPS}','-q:v','3',str(d/'%04d.jpg')],check=True); NQ[c]=len(list(d.iterdir())); LUZ[c]=luz(d/f'{max(1,NQ[c]//3):04d}.jpg')
    recortar(r,cenas)
    tot=int(r['tot']*FPS); (TMP/'o').mkdir(); ts=[float(q) for q in x.teste.split(',')] if x.teste else None
    def parte(p,q):
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            ch=os.environ.get('CHROME'); b=pw.chromium.launch(**({'executable_path':ch} if ch else {}),args=['--allow-file-access-from-files','--no-sandbox']); g=b.new_page(viewport={'width':1080,'height':1920}); pg=TMP/f'p{p}.html'
            fix=lambda h:h.replace('ASSETS/',ASSETS.as_uri()+'/').replace('"FR/','"fr/').replace('"MT/','"mt/')
            pg.write_text('<!doctype html><meta charset=utf8><style>'+fix(CSS)+'</style><body><div id=x></div>'); g.goto(pg.as_uri())
            for i in (range(len(ts)) if ts else range(p,tot,q)):
                t=ts[i] if ts else i/FPS
                g.evaluate("async h=>{x.innerHTML=h;await Promise.all([...document.images].map(i=>i.decode().catch(()=>0)));await document.fonts.ready}",fix(frame(r,t))); g.screenshot(path=str(TMP/'o'/f'{i:04d}.jpg'),type='jpeg',quality=93)
            b.close()
    import multiprocessing as mp
    if ts:
        parte(0,1); import shutil; shutil.copytree(TMP/'o',x.saida,dirs_exist_ok=True); return
    q=max(1,min(4,os.cpu_count() or 2)); ps=[mp.get_context('fork').Process(target=parte,args=(i,q)) for i in range(q)]; [p.start() for p in ps]; [p.join() for p in ps]
    if any(p.exitcode for p in ps) or len(list((TMP/'o').iterdir()))!=tot: sys.exit('faltaram quadros')
    subprocess.run(['ffmpeg','-v','error','-y','-framerate',str(FPS),'-i',str(TMP/'o'/'%04d.jpg'),'-c:v','libx264','-crf','20','-preset','medium','-maxrate','12M','-bufsize','24M','-pix_fmt','yuv420p','-movflags','+faststart',x.saida],check=True)
    pathlib.Path(x.saida+'.sons.json').write_text(json.dumps({'duracao':r['tot'],'sons':sons(r)}))
    rv=r['rev']; subprocess.run(['ffmpeg','-v','error','-y','-stream_loop','-1','-i',str(MUS/'urgente.mp3'),'-stream_loop','-1','-i',str(MUS/'animada.mp3'),'-filter_complex',f"[0:a]atrim=0:{rv:.3f},volume=0.72,afade=t=out:st={max(0,rv-.35):.3f}:d=0.3[a];[1:a]atrim=0:{r['tot']-rv:.3f},asetpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=0:a=1[c]",'-map','[c]',x.saida+'.musica.wav'],check=True)
    tc={'noite':T[2]+.95,'parado':min(E[0],T[1]-.4),'correria':E[4]-.1,'fome':E[2]-.05,'domingo':E[1]-.1,'duas':E[4]-.1}[hist]; import shutil; shutil.copy(TMP/'o'/f'{min(tot-1,int(tc*FPS)):04d}.jpg',x.saida+'.capa.jpg')
    print('ok:',x.saida,tot,'quadros'); shutil.rmtree(TMP,ignore_errors=True)
if __name__=='__main__': principal()
