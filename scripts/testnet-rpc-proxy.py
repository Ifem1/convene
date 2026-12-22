from http.server import BaseHTTPRequestHandler,HTTPServer
import subprocess
class Handler(BaseHTTPRequestHandler):
 def do_POST(self):
  data=self.rfile.read(int(self.headers['Content-Length']))
  result=subprocess.run(['curl','-fsS','--max-time','30','-H','Content-Type: application/json','--data-binary','@-','https://data-seed-prebsc-1-s1.bnbchain.org:8545'],input=data,capture_output=True)
  self.send_response(200 if result.returncode==0 else 502);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(result.stdout)
 def log_message(self,*args): pass
HTTPServer(('127.0.0.1',18549),Handler).serve_forever()
