"""Windows x64 CPython 3.12 build helper. Only use in an isolated Pane build."""
import json
from pathlib import Path
import re
import uuid
import msilib as m
from msilib import schema, sequence

def guid(key):
    return '{' + str(uuid.uuid5(uuid.NAMESPACE_URL, 'https://github.com/You-cn-Hub/pane/next/'+key)).upper() + '}'

def main():
    if not m.AMD64 or not Path('.pane-owner').is_file():
        raise ValueError('Use npm run installer on x64 Windows')
    root = Path('payload')
    version = json.loads((root/'resources/app/package.json').read_text('utf-8'))['version']
    if not re.fullmatch(r'0\.2\.\d{1,5}-preview\.\d+', version):
        raise ValueError('Invalid version')
    product = version.split('-')[0]
    label = 'P' + product[2:]
    name = 'Pane Preview ' + label
    if Path('setup.msi').exists() or Path('pane.cab').exists():
        raise FileExistsError('Use a new workspace')
    db = m.init_database('setup.msi', schema, name, guid(version), product, 'You-cn-Hub')
    info = db.GetSummaryInformation(10)
    info.SetProperty(m.PID_WORDCOUNT, 10)
    info.SetProperty(m.PID_PAGECOUNT, 500)
    info.Persist()
    def add(table,rows):
        if rows:
            m.add_data(db,table,rows)
    add('Property', [('ARPNOMODIFY','1'),('ARPURLINFOABOUT','https://github.com/You-cn-Hub/pane'),
                     ('INSTALLLEVEL','1'),('DefaultUIFont','PaneFont')])
    add('LaunchCondition',[('Installed OR (VersionNT64 AND NOT ALLUSERS)','Install for this user on Windows x64.')])
    add('Directory',[('TARGETDIR',None,'SourceDir'),('LocalAppDataFolder','TARGETDIR','.'),
                     ('UserPrograms','LocalAppDataFolder','Programs'),('PaneRoot','UserPrograms','PANEPREV|Pane Preview'),
                     ('PaneDir','PaneRoot','PANEAPP|'+label),('ProgramMenuFolder','TARGETDIR','.')])
    add('Feature',[('Pane',None,name,'Desktop application',1,1,'PaneDir',0)])
    folders = {root:'PaneDir'}
    comps,files,keys,archive,used = [],[],[],[],set()
    main_file = None
    for p in sorted(root.rglob('*')):
        if p.is_symlink() or p.is_junction() or not str(p).isascii() or p.name.lower() in ('panedata','portable.flag'):
            raise ValueError('Unexpected payload entry')
        if p.is_dir():
            key = 'D%07d' % len(folders)
            add('Directory',[(key,folders[p.parent],key+'|'+p.name)])
            folders[p] = key
            continue
        if not p.is_file():
            raise ValueError('Unexpected file')
        number = len(files)+1
        file_id = 'F%07d' % number
        directory = folders[p.parent]
        component = 'C'+directory
        if directory not in used:
            used.add(directory)
            registry = 'R'+directory
            comps.append((component,guid(version+'/'+p.parent.as_posix()),directory,260,None,registry))
            keys.append((registry,1,'Software\\You-cn-Hub\\PanePreview\\'+label,directory,'#1',component))
        files.append((file_id,component,file_id+'|'+p.name,p.stat().st_size,None,None,512,number))
        archive.append((str(p),file_id))
        if p == root/'Pane-Next.exe':
            main_file = file_id
    if not main_file or len(files)<50 or len(comps)>1500:
        raise ValueError('Incomplete payload')
    add('Component',comps)
    add('FeatureComponents',[('Pane',c[0]) for c in comps])
    add('Registry',keys)
    add('File',files)
    add('Shortcut',[('StartPane','ProgramMenuFolder','PANENEXT|'+name,'CPaneDir','[#'+main_file+']',
                     None,name,None,None,None,1,'PaneDir')])
    add('TextStyle',[('PaneFont','Segoe UI',9,None,0)])
    add('Dialog',[('Welcome',50,50,330,154,3,name,'Cancel','Cancel','Cancel')])
    add('Control',[
        ('Welcome','Intro','Text',16,14,300,86,3,None,
         'Install or repair [ProductName] for your account only?\n\n[PaneDir]\n\nAdds a Start menu shortcut. Other versions and user profiles are preserved.',
         None,None),
        ('Welcome','Cancel','PushButton',160,116,70,22,3,None,'Cancel','Apply',None),
        ('Welcome','Apply','PushButton',238,116,76,22,3,None,'Install','Cancel',None)])
    add('ControlEvent',[('Welcome','Cancel','EndDialog','Exit','1',1),
                        ('Welcome','Apply','EndDialog','Return','1',1)])
    for table in sequence.tables:
        rows = [row for row in getattr(sequence,table) if row[2]>0]
        if table == 'InstallUISequence':
            rows.append(('Welcome','NOT REMOVE AND NOT REINSTALL',1200))
        add(table,rows)
    m.FCICreate('pane.cab',archive)
    add('Media',[(1,len(files),None,'#pane.cab',None,None)])
    m.add_stream(db,'pane.cab','pane.cab')
    db.Commit()
    print('MSI',name,len(files),'files',len(comps),'components',guid(version))

if __name__ == '__main__':
    main()
